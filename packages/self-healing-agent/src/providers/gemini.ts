import type { ChatMessage, ChatOptions, FetchLike, LLMProvider } from '../types';
import { ensureOk, ProviderError } from './errors';
import { readSse } from './stream';

export const GEMINI_DEFAULT_URL = 'https://generativelanguage.googleapis.com/v1beta';

export class GeminiProvider implements LLMProvider {
  readonly id = 'gemini' as const;
  constructor(
    readonly model: string,
    private readonly apiKey: string,
    private readonly baseUrl = GEMINI_DEFAULT_URL,
    private readonly fetchImpl: FetchLike = (...a) => fetch(...a),
  ) {
    if (!apiKey) throw new ProviderError('gemini', 'An API key is required');
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const url = `${this.baseUrl.replace(/\/$/, '')}/models/${encodeURIComponent(this.model)}:streamGenerateContent?alt=sse`;
    const response = await this.fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify({
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: messages
          .filter((m) => m.role !== 'system')
          .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        ...(options.temperature !== undefined ? { generationConfig: { temperature: options.temperature } } : {}),
      }),
      signal: options.signal,
    });
    await ensureOk('gemini', response);
    let text = '';
    for await (const { data } of readSse(response.body)) {
      const json = JSON.parse(data) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message: string } };
      if (json.error) throw new ProviderError('gemini', json.error.message);
      const delta = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
      if (delta) {
        text += delta;
        options.onToken?.(delta);
      }
    }
    return text;
  }
}
