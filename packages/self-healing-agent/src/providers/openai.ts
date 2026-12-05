import type { ChatMessage, ChatOptions, FetchLike, LLMProvider } from '../types';
import { ensureOk, ProviderError } from './errors';
import { readSse } from './stream';

export const OPENAI_DEFAULT_URL = 'https://api.openai.com/v1';

/** OpenAI Chat Completions (also works with OpenAI-compatible gateways via `baseUrl`). */
export class OpenAIProvider implements LLMProvider {
  readonly id = 'openai' as const;
  constructor(
    readonly model: string,
    private readonly apiKey: string,
    private readonly baseUrl = OPENAI_DEFAULT_URL,
    private readonly fetchImpl: FetchLike = (...a) => fetch(...a),
  ) {
    if (!apiKey) throw new ProviderError('openai', 'An API key is required');
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    const response = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({ model: this.model, messages, stream: true, ...(options.temperature !== undefined ? { temperature: options.temperature } : {}) }),
      signal: options.signal,
    });
    await ensureOk('openai', response);
    let text = '';
    for await (const { data } of readSse(response.body)) {
      if (data === '[DONE]') break;
      const json = JSON.parse(data) as { choices?: { delta?: { content?: string } }[]; error?: { message: string } };
      if (json.error) throw new ProviderError('openai', json.error.message);
      const delta = json.choices?.[0]?.delta?.content ?? '';
      if (delta) {
        text += delta;
        options.onToken?.(delta);
      }
    }
    return text;
  }
}
