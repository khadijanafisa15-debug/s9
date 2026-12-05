import type { ChatMessage, ChatOptions, FetchLike, LLMProvider } from '../types';
import { ensureOk, ProviderError } from './errors';
import { readSse } from './stream';

export const ANTHROPIC_DEFAULT_URL = 'https://api.anthropic.com/v1';

export class AnthropicProvider implements LLMProvider {
  readonly id = 'anthropic' as const;
  constructor(
    readonly model: string,
    private readonly apiKey: string,
    private readonly baseUrl = ANTHROPIC_DEFAULT_URL,
    private readonly maxTokens = 16000,
    private readonly fetchImpl: FetchLike = (...a) => fetch(...a),
  ) {
    if (!apiKey) throw new ProviderError('anthropic', 'An API key is required');
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const response = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, '')}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        // Required for BYOK calls made directly from the browser.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: this.maxTokens,
        stream: true,
        ...(system ? { system } : {}),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
        messages: messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })),
      }),
      signal: options.signal,
    });
    await ensureOk('anthropic', response);
    let text = '';
    for await (const { data } of readSse(response.body)) {
      const json = JSON.parse(data) as { type: string; delta?: { type?: string; text?: string }; error?: { message: string } };
      if (json.type === 'error') throw new ProviderError('anthropic', json.error?.message ?? 'Stream error');
      if (json.type === 'content_block_delta' && json.delta?.type === 'text_delta' && json.delta.text) {
        text += json.delta.text;
        options.onToken?.(json.delta.text);
      }
      if (json.type === 'message_stop') break;
    }
    return text;
  }
}
