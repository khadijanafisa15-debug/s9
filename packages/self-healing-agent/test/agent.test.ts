import { describe, expect, it, vi } from 'vitest';
import { SelfHealingAgent, type AgentEvent } from '../src/agent';
import type { ChatMessage, Diagnostic, LLMProvider, ProjectFiles, Verifier } from '../src/types';

function scriptedProvider(responses: string[]) {
  const calls: ChatMessage[][] = [];
  const provider: LLMProvider = {
    id: 'ollama',
    model: 'test',
    chat: vi.fn(async (messages: ChatMessage[], options) => {
      calls.push(messages.map((m) => ({ ...m })));
      const text = responses[calls.length - 1] ?? '';
      for (const ch of text.match(/[\s\S]{1,16}/g) ?? []) options?.onToken?.(ch);
      return text;
    }),
  };
  return { provider, calls };
}

function scriptedVerifier(results: Diagnostic[][]) {
  const seen: ProjectFiles[] = [];
  const verifier = {
    verify: vi.fn(async (files: ProjectFiles) => {
      seen.push(files);
      const diagnostics = results[seen.length - 1] ?? [];
      return { ok: diagnostics.length === 0, diagnostics, html: diagnostics.length ? undefined : '<html>' };
    }),
  } satisfies Verifier;
  return { verifier, seen };
}

const base: ProjectFiles = { 'src/main.tsx': 'main', 'src/App.tsx': 'old app\n' };
const file = (path: string, body: string) => `<s9-file path="${path}">\n${body}\n</s9-file>`;
const typeError: Diagnostic = { source: 'typescript', file: 'src/App.tsx', line: 2, code: 'TS2322', message: "Type 'string' is not assignable to type 'number'." };

describe('SelfHealingAgent', () => {
  it('lands verified code on the first attempt', async () => {
    const { provider, calls } = scriptedProvider([`Made a counter.\n${file('src/App.tsx', 'new app')}`]);
    const { verifier } = scriptedVerifier([[]]);
    const events: AgentEvent[] = [];
    const agent = new SelfHealingAgent({ provider, verifier, onEvent: (e) => events.push(e) });
    const result = await agent.run({ prompt: 'make a counter', files: base, history: [{ role: 'user', content: 'earlier' }] });

    expect(result).toMatchObject({ ok: true, attempts: 1, changed: ['src/App.tsx'], explanation: 'Made a counter.', conversational: false });
    expect(result.files['src/App.tsx']).toBe('new app\n');
    expect(result.verification?.html).toBe('<html>');
    expect(calls[0]!.map((m) => m.role)).toEqual(['system', 'user', 'user']);
    expect(calls[0]![2]!.content).toContain('make a counter');
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['attempt', 'token', 'files', 'verifying']));
    expect(events.filter((e) => e.type === 'token').at(-1)).toMatchObject({ text: `Made a counter.\n${file('src/App.tsx', 'new app')}` });
  });

  it('silently feeds compiler errors back until the code verifies', async () => {
    const { provider, calls } = scriptedProvider([file('src/App.tsx', 'broken'), `Fixed the type.\n${file('src/App.tsx', 'fixed')}`]);
    const { verifier, seen } = scriptedVerifier([[typeError], []]);
    const events: AgentEvent[] = [];
    const result = await new SelfHealingAgent({ provider, verifier, onEvent: (e) => events.push(e) }).run({ prompt: 'p', files: base });

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(result.files['src/App.tsx']).toBe('fixed\n');
    expect(seen.map((f) => f['src/App.tsx'])).toEqual(['broken\n', 'fixed\n']);
    const repairTurn = calls[1]!.at(-1)!;
    expect(repairTurn.role).toBe('user');
    expect(repairTurn.content).toContain('src/App.tsx:2 Type');
    expect(calls[1]!.at(-2)).toEqual({ role: 'assistant', content: file('src/App.tsx', 'broken') });
    expect(events.find((e) => e.type === 'attempt' && e.attempt === 2)).toMatchObject({ phase: 'repair' });
  });

  it('gives up after maxAttempts and returns the failing candidate with diagnostics', async () => {
    const { provider } = scriptedProvider([file('src/App.tsx', 'a'), file('src/App.tsx', 'b')]);
    const { verifier } = scriptedVerifier([[typeError], [typeError]]);
    const result = await new SelfHealingAgent({ provider, verifier, maxAttempts: 2 }).run({ prompt: 'p', files: base });
    expect(result).toMatchObject({ ok: false, attempts: 2, diagnostics: [typeError] });
    expect(result.files['src/App.tsx']).toBe('b\n');
  });

  it('returns conversational answers without verifying', async () => {
    const { provider } = scriptedProvider(['Which colour palette would you like?']);
    const { verifier } = scriptedVerifier([]);
    const result = await new SelfHealingAgent({ provider, verifier }).run({ prompt: 'make it pretty', files: base });
    expect(result).toMatchObject({ ok: true, conversational: true, files: base, explanation: 'Which colour palette would you like?' });
    expect(verifier.verify).not.toHaveBeenCalled();
  });

  it('asks again when a repair turn returns no files', async () => {
    const { provider, calls } = scriptedProvider([file('src/App.tsx', 'a'), 'Sorry about that!', file('src/App.tsx', 'c')]);
    const { verifier } = scriptedVerifier([[typeError], []]);
    const result = await new SelfHealingAgent({ provider, verifier }).run({ prompt: 'p', files: base });
    expect(result).toMatchObject({ ok: true, attempts: 3 });
    expect(calls[2]!.at(-1)!.content).toContain('No <s9-file> blocks');
  });

  it('applies deletions and tracks them', async () => {
    const { provider } = scriptedProvider([`${file('src/App.tsx', 'x')}\n<s9-delete path="src/main.tsx" />`]);
    const { verifier, seen } = scriptedVerifier([[]]);
    const result = await new SelfHealingAgent({ provider, verifier }).run({ prompt: 'p', files: base });
    expect(result.deleted).toEqual(['src/main.tsx']);
    expect(seen[0]).not.toHaveProperty('src/main.tsx');
  });

  it('repairs runtime errors reported by the preview', async () => {
    const { provider, calls } = scriptedProvider([file('src/App.tsx', 'safe')]);
    const { verifier } = scriptedVerifier([[]]);
    const runtime: Diagnostic = { source: 'runtime', message: "Cannot read properties of undefined (reading 'map')" };
    const result = await new SelfHealingAgent({ provider, verifier }).repair({ files: base, diagnostics: [runtime] });
    expect(result.ok).toBe(true);
    expect(calls[0]!.at(-1)!.content).toContain("[runtime] Cannot read properties of undefined (reading 'map')");
  });

  it('honours abort signals', async () => {
    const { provider } = scriptedProvider([file('src/App.tsx', 'x')]);
    const { verifier } = scriptedVerifier([[]]);
    const controller = new AbortController();
    controller.abort();
    await expect(new SelfHealingAgent({ provider, verifier }).run({ prompt: 'p', files: base, signal: controller.signal })).rejects.toThrow();
    expect(provider.chat).not.toHaveBeenCalled();
  });
});
