import type { ChatMessage, ChatOptions, FetchLike, LLMProvider } from '../types';
import { ensureOk, ProviderError } from './errors';
import { readNdjson } from './stream';

export const OLLAMA_DEFAULT_URL = 'http://localhost:11434';

export class OllamaProvider implements LLMProvider {
  readonly id = 'ollama' as const;
  constructor(
    readonly model: string,
    private readonly baseUrl = OLLAMA_DEFAULT_URL,
    private readonly fetchImpl: FetchLike = (...a) => fetch(...a),
  ) {}

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, '')}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: this.model, messages, stream: true, options: { temperature: options.temperature ?? 0.2 } }),
        signal: options.signal,
      });
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') throw error;
      throw new ProviderError('ollama', `Cannot reach Ollama at ${this.baseUrl}. Start it with OLLAMA_ORIGINS="*" ollama serve`);
    }
    await ensureOk('ollama', response);
    let text = '';
    for await (const chunk of readNdjson<{ message?: { content?: string }; error?: string; done?: boolean }>(response.body)) {
      if (chunk.error) throw new ProviderError('ollama', chunk.error);
      const delta = chunk.message?.content ?? '';
      if (delta) {
        text += delta;
        options.onToken?.(delta);
      }
    }
    return text;
  }

  /** Lists locally pulled models (`GET /api/tags`). */
  async listModels(): Promise<string[]> {
    const response = await ensureOk('ollama', await this.fetchImpl(`${this.baseUrl.replace(/\/$/, '')}/api/tags`));
    const json = (await response.json()) as { models?: { name: string }[] };
    return (json.models ?? []).map((m) => m.name);
  }
}
