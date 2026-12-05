import { createProvider, type LLMProvider } from '@s9/self-healing-agent';
import type { ProjectFiles } from '@s9/wasm-sandbox/browser';
import { createLicenseClientFromEnv, type PolarLicenseClient } from './license';
import { createStudioVerifier, type StudioVerification, type StudioVerifierOptions } from './sandbox';
import { toProviderConfig, type StudioSettings } from './settings';

export interface StudioVerifier {
  verify(files: ProjectFiles): Promise<StudioVerification>;
}

/** Everything the studio talks to — swappable for tests and alternative runtimes. */
export interface StudioDeps {
  createProvider(settings: StudioSettings): LLMProvider;
  createVerifier(options: StudioVerifierOptions): StudioVerifier;
  license: PolarLicenseClient;
}

export function defaultDeps(): StudioDeps {
  return {
    createProvider: (settings) => createProvider(toProviderConfig(settings)),
    createVerifier: createStudioVerifier,
    license: createLicenseClientFromEnv(),
  };
}
