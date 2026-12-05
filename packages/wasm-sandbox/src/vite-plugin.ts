import type { Plugin } from 'vite';
import { loadNodeLibFiles } from './node.ts';

export const LIBS_MODULE_ID = 'virtual:s9-sandbox-libs';
const RESOLVED_ID = `\0${LIBS_MODULE_ID}`;

/** Exposes the bundled TypeScript/React declaration files as `virtual:s9-sandbox-libs`. */
export function s9SandboxLibs(): Plugin {
  return {
    name: 's9-sandbox-libs',
    resolveId(id) {
      return id === LIBS_MODULE_ID ? RESOLVED_ID : undefined;
    },
    load(id) {
      if (id !== RESOLVED_ID) return undefined;
      return `export default ${JSON.stringify(loadNodeLibFiles())};`;
    },
  };
}
