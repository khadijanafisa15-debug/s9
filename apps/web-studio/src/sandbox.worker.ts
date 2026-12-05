/// <reference lib="webworker" />
import { exposeSandbox, InBrowserSandbox } from '@s9/wasm-sandbox';
import wasmURL from 'esbuild-wasm/esbuild.wasm?url';

const sandbox = new InBrowserSandbox({
  libFiles: async () => (await import('virtual:s9-sandbox-libs')).default,
  esbuild: { wasmURL, worker: false },
});

exposeSandbox(sandbox, self as unknown as Parameters<typeof exposeSandbox>[1]);
