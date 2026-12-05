import { describe, expect, it } from 'vitest';
import { AnthropicProvider, createProvider, GeminiProvider, OllamaProvider, OpenAIProvider, ProviderError, readSse } from '../src/providers';
import { mockFetch, sse, streamResponse } from './helpers';

const messages = [
  { role: 'system' as const, content: 'sys' },
  { role: 'user' as const, content: 'hi' },
];

function bodyOf(fetchMock: ReturnType<typeof mockFetch>) {
  const [url, init] = fetchMock.mock.calls[0]!;
  return { url, init: init!, json: JSON.parse(String(init!.body)) };
}

describe('stream parsing', () => {
  it('handles SSE split across chunks, comments and multi-line data', async () => {
    const res = streamResponse([': ping\n', 'event: a\nda', 'ta: 1\ndata: 2\n\n', 'data: 3\n\n']);
    const events = [];
    for await (const e of readSse(res.body)) events.push(e);
    expect(events).toEqual([
      { event: 'a', data: '1\n2' },
      { event: undefined, data: '3' },
    ]);
  });
});

describe('OllamaProvider', () => {
  it('streams NDJSON from localhost:11434/api/chat', async () => {
    const fetchMock = mockFetch(
      streamResponse(['{"message":{"content":"Hel"},"done":false}\n{"message":{"con', 'tent":"lo"},"done":false}\n', '{"done":true}\n']),
    );
    const tokens: string[] = [];
    const text = await new OllamaProvider('qwen2.5-coder:7b', undefined, fetchMock).chat(messages, { onToken: (t) => tokens.push(t) });
    expect(text).toBe('Hello');
    expect(tokens).toEqual(['Hel', 'lo']);
    const { url, json } = bodyOf(fetchMock);
    expect(url).toBe('http://localhost:11434/api/chat');
    expect(json).toMatchObject({ model: 'qwen2.5-coder:7b', stream: true, messages });
  });

  it('explains how to start Ollama when unreachable', async () => {
    const provider = new OllamaProvider('m', undefined, async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(provider.chat(messages)).rejects.toThrow(/OLLAMA_ORIGINS/);
  });

  it('surfaces in-stream errors and lists models', async () => {
    await expect(new OllamaProvider('m', undefined, mockFetch(streamResponse(['{"error":"model not found"}\n']))).chat(messages)).rejects.toThrow(
      'model not found',
    );
    const list = new OllamaProvider('m', 'http://box:11434/', mockFetch(Response.json({ models: [{ name: 'llama3' }, { name: 'qwen' }] })));
    expect(await list.listModels()).toEqual(['llama3', 'qwen']);
  });
});

describe('OpenAIProvider', () => {
  it('streams chat completions with bearer auth', async () => {
    const fetchMock = mockFetch(streamResponse(sse([{ choices: [{ delta: { content: 'a' } }] }, { choices: [{ delta: {} }] }, { choices: [{ delta: { content: 'b' } }] }, '[DONE]'])));
    const text = await new OpenAIProvider('gpt-x', 'sk-test', undefined, fetchMock).chat(messages);
    expect(text).toBe('ab');
    const { url, init, json } = bodyOf(fetchMock);
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer sk-test');
    expect(json).toMatchObject({ model: 'gpt-x', stream: true, messages });
  });

  it('maps HTTP errors to ProviderError with a key hint', async () => {
    const fetchMock = mockFetch(Response.json({ error: { message: 'Incorrect API key' } }, { status: 401 }));
    const err = await new OpenAIProvider('gpt-x', 'bad', undefined, fetchMock).chat(messages).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.status).toBe(401);
    expect(err.message).toMatch(/Incorrect API key — check your API key/);
  });

  it('requires a key', () => {
    expect(() => new OpenAIProvider('m', '')).toThrow(/API key/);
  });
});

describe('AnthropicProvider', () => {
  it('sends system separately with browser-access headers and parses text deltas', async () => {
    const fetchMock = mockFetch(
      streamResponse(
        sse(
          [
            { type: 'message_start' },
            { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi ' } },
            { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{}' } },
            { type: 'content_block_delta', delta: { type: 'text_delta', text: 'there' } },
            { type: 'message_stop' },
          ],
          { named: true },
        ),
      ),
    );
    const text = await new AnthropicProvider('claude-x', 'sk-ant', undefined, 4096, fetchMock).chat(messages);
    expect(text).toBe('Hi there');
    const { url, init, json } = bodyOf(fetchMock);
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers).toMatchObject({ 'x-api-key': 'sk-ant', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
    expect(json).toMatchObject({ model: 'claude-x', system: 'sys', max_tokens: 4096, stream: true, messages: [{ role: 'user', content: 'hi' }] });
  });

  it('throws on stream error events', async () => {
    const fetchMock = mockFetch(streamResponse(sse([{ type: 'error', error: { message: 'overloaded' } }])));
    await expect(new AnthropicProvider('c', 'k', undefined, 100, fetchMock).chat(messages)).rejects.toThrow('overloaded');
  });
});

describe('GeminiProvider', () => {
  it('uses streamGenerateContent with systemInstruction and model role mapping', async () => {
    const fetchMock = mockFetch(
      streamResponse(sse([{ candidates: [{ content: { parts: [{ text: 'Gem' }] } }] }, { candidates: [{ content: { parts: [{ text: 'ini' }] } }] }])),
    );
    const text = await new GeminiProvider('gemini-x', 'g-key', undefined, fetchMock).chat([...messages, { role: 'assistant', content: 'prev' }]);
    expect(text).toBe('Gemini');
    const { url, init, json } = bodyOf(fetchMock);
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-x:streamGenerateContent?alt=sse');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('g-key');
    expect(json.systemInstruction).toEqual({ parts: [{ text: 'sys' }] });
    expect(json.contents.map((c: { role: string }) => c.role)).toEqual(['user', 'model']);
  });
});

describe('createProvider', () => {
  it('builds each provider with default models', () => {
    expect(createProvider({ provider: 'ollama', model: '' }).model).toBe('qwen2.5-coder:7b');
    expect(createProvider({ provider: 'openai', model: 'o', apiKey: 'k' })).toBeInstanceOf(OpenAIProvider);
    expect(createProvider({ provider: 'anthropic', model: 'c', apiKey: 'k' })).toBeInstanceOf(AnthropicProvider);
    expect(createProvider({ provider: 'gemini', model: '', apiKey: 'k' }).model).toBe('gemini-2.5-flash');
    expect(() => createProvider({ provider: 'anthropic', model: 'c' })).toThrow(ProviderError);
  });
});
