/** TypeScript standard library files bundled into the sandbox (ES2020 + DOM). */
export const TS_LIB_PATTERN = /^lib\.(es5|es20(15|16|17|18|19|20)(\.[\w.]+)?|dom(\.iterable|\.asynciterable)?|decorators(\.legacy)?)\.d\.ts$/;

export const TS_LIB_ROOT = '/lib';

/** Declaration packages exposed to generated apps at `/node_modules/<name>/…`. */
export const TYPE_PACKAGES: { name: string; files: string[]; resolveFrom?: string }[] = [
  { name: '@types/react', files: ['package.json', 'index.d.ts', 'global.d.ts', 'jsx-runtime.d.ts', 'jsx-dev-runtime.d.ts'] },
  { name: '@types/react-dom', files: ['package.json', 'index.d.ts', 'client.d.ts'] },
  { name: 'csstype', files: ['package.json', 'index.d.ts'], resolveFrom: '@types/react' },
];

export const COMPILER_LIBS = ['lib.es2020.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'];
