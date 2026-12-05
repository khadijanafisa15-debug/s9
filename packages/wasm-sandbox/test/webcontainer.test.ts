import { describe, expect, it, vi } from 'vitest';
import { STARTER_FILES } from '../src/template';
import { toFileSystemTree, WebContainerSandbox, type ProcessLike, type WebContainerLike } from '../src/webcontainer-sandbox';

function proc(code: number, output = ''): ProcessLike {
  return {
    output: new ReadableStream<string>({
      start(controller) {
        if (output) controller.enqueue(output);
        controller.close();
      },
    }),
    exit: Promise.resolve(code),
    kill: () => {},
  };
}

function fakeContainer(results: Record<string, ProcessLike | (() => ProcessLike)>) {
  let readyListener: ((port: number, url: string) => void) | undefined;
  const container: WebContainerLike & { calls: string[] } = {
    calls: [],
    mount: vi.fn(async () => {}),
    fs: { rm: vi.fn(async () => {}) },
    teardown: vi.fn(),
    on: (_event, listener) => {
      readyListener = listener;
      return () => {};
    },
    spawn: vi.fn(async (cmd: string, args: string[]) => {
      const key = [cmd, ...args].join(' ');
      container.calls.push(key);
      if (key === 'npm run dev') queueMicrotask(() => readyListener?.(5173, 'https://preview.local'));
      const match = Object.entries(results).find(([prefix]) => key.startsWith(prefix));
      const r = match?.[1] ?? proc(0);
      return typeof r === 'function' ? r() : r;
    }),
  };
  return container;
}

describe('WebContainerSandbox', () => {
  it('converts flat files into a WebContainer tree', () => {
    expect(toFileSystemTree({ 'a.txt': 'A', 'src/b/c.ts': 'C' })).toEqual({
      'a.txt': { file: { contents: 'A' } },
      src: { directory: { b: { directory: { 'c.ts': { file: { contents: 'C' } } } } } },
    });
  });

  it('installs once, type-checks, builds and returns the dev server URL', async () => {
    const container = fakeContainer({});
    const sandbox = new WebContainerSandbox({ boot: async () => container });
    const first = await sandbox.verify(STARTER_FILES);
    expect(first).toMatchObject({ ok: true, url: 'https://preview.local' });
    expect(container.calls).toEqual(['npm install --no-audit --no-fund', 'npx tsc --noEmit -p . --pretty false', 'npx vite build --logLevel error', 'npm run dev']);

    container.calls.length = 0;
    await sandbox.verify({ ...STARTER_FILES, 'src/App.tsx': 'export default () => null;' });
    expect(container.calls).toEqual(['npx tsc --noEmit -p . --pretty false', 'npx vite build --logLevel error']);
  });

  it('returns parsed tsc diagnostics and skips the build', async () => {
    const container = fakeContainer({ 'npx tsc': proc(2, "src/App.tsx(1,5): error TS2322: Bad.\n") });
    const sandbox = new WebContainerSandbox({ boot: async () => container });
    const result = await sandbox.verify(STARTER_FILES);
    expect(result.ok).toBe(false);
    expect(result.diagnostics).toEqual([{ source: 'typescript', file: 'src/App.tsx', line: 1, column: 5, code: 'TS2322', message: 'Bad.' }]);
    expect(container.calls.some((c) => c.startsWith('npx vite'))).toBe(false);
  });

  it('surfaces npm install and vite build failures', async () => {
    const failingInstall = new WebContainerSandbox({ boot: async () => fakeContainer({ 'npm install': proc(1, 'ERR! 404 not-a-package') }) });
    expect((await failingInstall.verify(STARTER_FILES)).diagnostics[0]!.message).toMatch(/npm install failed:[\s\S]*404/);

    const failingBuild = new WebContainerSandbox({ boot: async () => fakeContainer({ 'npx vite': proc(1, '\u001b[31merror\u001b[0m during build') }) });
    expect((await failingBuild.verify(STARTER_FILES)).diagnostics[0]).toEqual({ source: 'build', message: 'error during build' });
  });

  it('removes deleted files on re-sync', async () => {
    const container = fakeContainer({});
    const sandbox = new WebContainerSandbox({ boot: async () => container });
    await sandbox.sync({ ...STARTER_FILES, 'src/old.ts': 'export {}' });
    await sandbox.sync(STARTER_FILES);
    expect(container.fs.rm).toHaveBeenCalledWith('src/old.ts', { force: true });
    await sandbox.dispose();
    expect(container.teardown).toHaveBeenCalled();
  });
});
