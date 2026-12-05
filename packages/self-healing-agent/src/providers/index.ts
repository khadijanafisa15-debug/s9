import type { FetchLike, LLMProvider, ProviderConfig, ProviderId } from '../types';
import { AnthropicProvider } from './anthropic';
import { ProviderError } from './errors';
import { GeminiProvider } from './gemini';
import { OllamaProvider } from './ollama';
import { OpenAIProvider } from './openai';

export { AnthropicProvider, ANTHROPIC_DEFAULT_URL } from './anthropic';
export { ensureOk, ProviderError } from './errors';
export { GeminiProvider, GEMINI_DEFAULT_URL } from './gemini';
export { OllamaProvider, OLLAMA_DEFAULT_URL } from './ollama';
export { OpenAIProvider, OPENAI_DEFAULT_URL } from './openai';
export { readLines, readNdjson, readSse, type SseEvent } from './stream';

export const PROVIDERS: Record<ProviderId, { label: string; defaultModel: string; requiresKey: boolean; keyUrl?: string }> = {
  ollama: { label: 'Ollama (local)', defaultModel: 'qwen2.5-coder:7b', requiresKey: false },
  openai: { label: 'OpenAI', defaultModel: 'gpt-4.1-mini', requiresKey: true, keyUrl: 'https://platform.openai.com/api-keys' },
  anthropic: { label: 'Anthropic', defaultModel: 'claude-sonnet-4-5', requiresKey: true, keyUrl: 'https://console.anthropic.com/settings/keys' },
  gemini: { label: 'Google Gemini', defaultModel: 'gemini-2.5-flash', requiresKey: true, keyUrl: 'https://aistudio.google.com/apikey' },
};

export function createProvider(config: ProviderConfig, fetchImpl?: FetchLike): LLMProvider {
  const model = config.model || PROVIDERS[config.provider].defaultModel;
  const key = config.apiKey ?? '';
  switch (config.provider) {
    case 'ollama':
      return new OllamaProvider(model, config.baseUrl || undefined, fetchImpl);
    case 'openai':
      return new OpenAIProvider(model, key, config.baseUrl || undefined, fetchImpl);
    case 'anthropic':
      return new AnthropicProvider(model, key, config.baseUrl || undefined, config.maxTokens, fetchImpl);
    case 'gemini':
      return new GeminiProvider(model, key, config.baseUrl || undefined, fetchImpl);
    default:
      throw new ProviderError(config.provider, 'Unknown provider');
  }
}
