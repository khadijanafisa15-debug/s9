/// <reference types="vite/client" />
/// <reference path="../../../packages/wasm-sandbox/src/libs-virtual.d.ts" />

interface ImportMetaEnv {
  readonly VITE_POLAR_ORGANIZATION_ID?: string;
  readonly VITE_POLAR_API_URL?: string;
  readonly VITE_POLAR_CHECKOUT_URL?: string;
  readonly VITE_POLAR_BENEFIT_ID?: string;
  /** Set to "false" if your Polar license benefit does not use device activations. */
  readonly VITE_POLAR_ACTIVATIONS?: string;
}
