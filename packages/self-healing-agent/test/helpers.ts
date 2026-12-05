import { vi } from 'vitest';
import type { FetchLike } from '../src/types';

export function streamResponse(chunks: string[], init: ResponseInit = {}): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, ...init });
}

export function sse(events: unknown[], { named = false } = {}): string[] {
  return events.map((e) => {
    const data = typeof e === 'string' ? e : JSON.stringify(e);
    const type = named && typeof e === 'object' && e && 'type' in e ? `event: ${(e as { type: string }).type}\n` : '';
    return `${type}data: ${data}\n\n`;
  });
}

export function mockFetch(response: Response | (() => Response)) {
  return vi.fn<FetchLike>(async () => (typeof response === 'function' ? response() : response));
}
