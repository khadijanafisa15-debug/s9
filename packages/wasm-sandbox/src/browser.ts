// Main-thread entry: everything except the TypeScript compiler and esbuild-wasm (those live in the worker).
export type { Diagnostic, DiagnosticSource, LibFiles, ProjectFiles, SandboxRuntime, VerifyResult } from './types';
export { formatDiagnostic, formatDiagnostics, parseTscOutput, stripAnsi } from './diagnostics';
export { dirname, extname, isBareSpecifier, joinPath, normalizePath, packageName } from './paths';
export { collectBarePackages, collectImports, findEntry, normalizeFiles } from './project';
export { BADGE_HREF, DEFAULT_PACKAGE_VERSIONS, badgeHtml, buildImportMap, createPreviewHtml, esmUrl, type PreviewOptions } from './preview';
export { createViteProject, slugify, type ScaffoldOptions } from './scaffold';
export { STARTER_FILES } from './template';
export type { PreviewRenderOptions, VerifyOptions } from './in-browser-sandbox';
export { WebContainerSandbox, toFileSystemTree, type WebContainerSandboxOptions } from './webcontainer-sandbox';
export { createSandboxClient, type PortLike, type SandboxClient } from './worker-rpc';
