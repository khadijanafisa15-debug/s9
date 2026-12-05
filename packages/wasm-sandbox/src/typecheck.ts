import ts from 'typescript';
import { COMPILER_LIBS, TS_LIB_ROOT } from './lib-files';
import { dirname, isBareSpecifier, packageName } from './paths';
import { collectImports } from './project';
import type { Diagnostic, LibFiles, ProjectFiles } from './types';

const SHIM_FILE = '/__s9_shims__.d.ts';
const CHECKED_EXTENSIONS = /\.(tsx?|jsx?|mjs)$/;

export const DEFAULT_COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  lib: COMPILER_LIBS,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  esModuleInterop: true,
  allowSyntheticDefaultImports: true,
  isolatedModules: true,
  resolveJsonModule: true,
  allowJs: true,
  checkJs: false,
  allowImportingTsExtensions: true,
  noUnusedLocals: false,
  noUnusedParameters: false,
  types: [],
};

/**
 * In-memory TypeScript program host. Lib/declaration source files are parsed once and reused,
 * and the previous program is passed back to the compiler for incremental structure reuse.
 */
export class TypeChecker {
  private readonly staticFiles: Map<string, string>;
  private readonly directories = new Set<string>();
  private readonly staticCache = new Map<string, ts.SourceFile>();
  private projectCache = new Map<string, { text: string; sf: ts.SourceFile }>();
  private oldProgram: ts.Program | undefined;

  constructor(libFiles: LibFiles, private readonly options: ts.CompilerOptions = DEFAULT_COMPILER_OPTIONS) {
    this.staticFiles = new Map(Object.entries(libFiles));
    for (const path of this.staticFiles.keys()) this.addDirs(path);
  }

  private addDirs(path: string) {
    for (let dir = dirname(path); dir && !this.directories.has(dir); dir = dirname(dir)) this.directories.add(dir);
    this.directories.add('/');
  }

  private hasTypes(pkg: string): boolean {
    return (
      this.staticFiles.has(`/node_modules/${pkg}/package.json`) ||
      this.staticFiles.has(`/node_modules/@types/${pkg.replace(/^@([^/]+)\//, '$1__')}/package.json`)
    );
  }

  /** Untyped npm packages are declared as `any` modules so generated apps may use any esm.sh package. */
  buildShims(files: ProjectFiles): string {
    const untyped = new Set<string>();
    for (const [path, source] of Object.entries(files)) {
      if (!CHECKED_EXTENSIONS.test(path)) continue;
      for (const spec of collectImports(source)) {
        if (isBareSpecifier(spec) && !this.hasTypes(packageName(spec))) untyped.add(packageName(spec));
      }
    }
    const lines = ['*.css', '*.svg', '*.png', '*.jpg', '*.jpeg', '*.gif', '*.webp'].map((p) => `declare module '${p}';`);
    for (const pkg of untyped) lines.push(`declare module '${pkg}';`, `declare module '${pkg}/*';`);
    return lines.join('\n');
  }

  check(files: ProjectFiles): Diagnostic[] {
    const projectFiles = new Map<string, string>();
    for (const [path, text] of Object.entries(files)) projectFiles.set(`/${path}`, text);
    projectFiles.set(SHIM_FILE, this.buildShims(files));
    const projectDirs = new Set<string>();
    for (const path of projectFiles.keys()) {
      for (let dir = dirname(path); dir; dir = dirname(dir)) projectDirs.add(dir);
    }

    const read = (fileName: string) => projectFiles.get(fileName) ?? this.staticFiles.get(fileName);
    const nextProjectCache = new Map<string, { text: string; sf: ts.SourceFile }>();

    const host: ts.CompilerHost = {
      getSourceFile: (fileName, languageVersion) => {
        const projectText = projectFiles.get(fileName);
        if (projectText !== undefined) {
          const cached = this.projectCache.get(fileName);
          const sf = cached?.text === projectText ? cached.sf : ts.createSourceFile(fileName, projectText, languageVersion, true);
          nextProjectCache.set(fileName, { text: projectText, sf });
          return sf;
        }
        const cached = this.staticCache.get(fileName);
        if (cached) return cached;
        const text = this.staticFiles.get(fileName);
        if (text === undefined) return undefined;
        const sf = ts.createSourceFile(fileName, text, languageVersion, true);
        this.staticCache.set(fileName, sf);
        return sf;
      },
      getDefaultLibFileName: () => `${TS_LIB_ROOT}/lib.d.ts`,
      writeFile: () => {},
      getCurrentDirectory: () => '/',
      getCanonicalFileName: (f) => f,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      fileExists: (f) => read(f) !== undefined,
      readFile: read,
      directoryExists: (raw) => {
        const d = raw.length > 1 ? raw.replace(/\/+$/, '') : raw;
        return d === '/' || this.directories.has(d) || projectDirs.has(d);
      },
      getDirectories: () => [],
    };

    const rootNames = [...projectFiles.keys()].filter((p) => p === SHIM_FILE || CHECKED_EXTENSIONS.test(p));
    const program = ts.createProgram({ rootNames, options: this.options, host, oldProgram: this.oldProgram });
    this.oldProgram = program;
    this.projectCache = nextProjectCache;

    const raw: ts.Diagnostic[] = [...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()];
    for (const sf of program.getSourceFiles()) {
      if (!projectFiles.has(sf.fileName) || sf.fileName === SHIM_FILE) continue;
      raw.push(...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf));
    }
    return raw.filter((d) => d.category === ts.DiagnosticCategory.Error).map(toDiagnostic);
  }
}

function toDiagnostic(d: ts.Diagnostic): Diagnostic {
  const out: Diagnostic = {
    source: 'typescript',
    code: `TS${d.code}`,
    message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
  };
  if (d.file && d.start !== undefined) {
    const { line, character } = d.file.getLineAndCharacterOfPosition(d.start);
    out.file = d.file.fileName.replace(/^\//, '');
    out.line = line + 1;
    out.column = character + 1;
  }
  return out;
}
