// esbuild-wasm's Node entry rejects jsdom's realm; studio tests inject fake sandboxes instead.
export const version = 'stub';
export async function initialize(): Promise<void> {}
export async function build(): Promise<never> {
  throw new Error('esbuild is stubbed in web-studio unit tests');
}
