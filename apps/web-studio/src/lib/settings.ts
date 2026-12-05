import { PROVIDERS, type ProviderConfig, type ProviderId } from '@s9/self-healing-agent';
import { browserStore, readJson, type KeyValueStore } from './storage';

export type RuntimeKind = 'in-browser' | 'webcontainer';

export interface StudioSettings {
  provider: ProviderId;
  models: Record<ProviderId, string>;
  /** BYOK keys stay in this browser's localStorage and are only sent to the provider's API. */
  apiKeys: Partial<Record<ProviderId, string>>;
  ollamaUrl: string;
  maxAttempts: number;
  runtime: RuntimeKind;
}

const KEY = 's9.settings.v1';

export const DEFAULT_SETTINGS: StudioSettings = {
  provider: 'ollama',
  models: {
    ollama: PROVIDERS.ollama.defaultModel,
    openai: PROVIDERS.openai.defaultModel,
    anthropic: PROVIDERS.anthropic.defaultModel,
    gemini: PROVIDERS.gemini.defaultModel,
  },
  apiKeys: {},
  ollamaUrl: 'http://localhost:11434',
  maxAttempts: 3,
  runtime: 'in-browser',
};

export function loadSettings(store: KeyValueStore = browserStore()): StudioSettings {
  const saved = readJson<Partial<StudioSettings>>(store, KEY) ?? {};
  return { ...DEFAULT_SETTINGS, ...saved, models: { ...DEFAULT_SETTINGS.models, ...saved.models }, apiKeys: { ...saved.apiKeys } };
}

export function saveSettings(settings: StudioSettings, store: KeyValueStore = browserStore()): void {
  store.setItem(KEY, JSON.stringify(settings));
}

export function toProviderConfig(settings: StudioSettings): ProviderConfig {
  const { provider } = settings;
  return {
    provider,
    model: settings.models[provider],
    apiKey: settings.apiKeys[provider],
    baseUrl: provider === 'ollama' ? settings.ollamaUrl : undefined,
  };
}

export function providerReady(settings: StudioSettings): boolean {
  return !PROVIDERS[settings.provider].requiresKey || Boolean(settings.apiKeys[settings.provider]?.trim());
}
