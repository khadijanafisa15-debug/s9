import { parseResponse } from './parser';
import { buildRepairPrompt, buildRuntimeRepairPrompt, buildUserPrompt, SYSTEM_PROMPT } from './prompts';
import type { ChatMessage, Diagnostic, LLMProvider, ProjectFiles, Verifier } from './types';

export type VerificationOf<V extends Verifier> = Awaited<ReturnType<V['verify']>>;

export type AgentEvent =
  | { type: 'attempt'; attempt: number; maxAttempts: number; phase: 'generate' | 'repair' }
  | { type: 'token'; attempt: number; delta: string; text: string }
  | { type: 'files'; attempt: number; changed: string[]; deleted: string[] }
  | { type: 'verifying'; attempt: number }
  | { type: 'diagnostics'; attempt: number; diagnostics: Diagnostic[] };

export interface AgentOptions<V extends Verifier> {
  provider: LLMProvider;
  verifier: V;
  /** Total LLM calls per request, including self-correction rounds. Default 3. */
  maxAttempts?: number;
  systemPrompt?: string;
  temperature?: number;
  onEvent?: (event: AgentEvent) => void;
}

export interface RunInput {
  prompt: string;
  files: ProjectFiles;
  /** Earlier conversation turns (keep them short: prompts + explanations, not code). */
  history?: ChatMessage[];
  signal?: AbortSignal;
}

export interface AgentResult<V> {
  ok: boolean;
  /** Verified files when `ok`; otherwise the last (failing) candidate. */
  files: ProjectFiles;
  changed: string[];
  deleted: string[];
  attempts: number;
  diagnostics: Diagnostic[];
  explanation: string;
  verification?: V;
  /** True when the model answered without touching any files. */
  conversational: boolean;
}

/**
 * Prompt → code → verify loop. Generated code only "lands" (is returned with ok=true) after the
 * verifier (type-check + build + runtime smoke test) passes; failures are fed back to the model
 * silently until it self-corrects or the attempt budget is spent.
 */
export class SelfHealingAgent<V extends Verifier> {
  private readonly maxAttempts: number;

  constructor(private readonly options: AgentOptions<V>) {
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  }

  run(input: RunInput): Promise<AgentResult<VerificationOf<V>>> {
    return this.loop(input.files, buildUserPrompt(input.prompt, input.files), input, false);
  }

  /** Repairs a project that verified but failed at runtime (e.g. errors reported by the preview iframe). */
  repair(input: { files: ProjectFiles; diagnostics: Diagnostic[]; history?: ChatMessage[]; signal?: AbortSignal }): Promise<AgentResult<VerificationOf<V>>> {
    const prompt = `${buildUserPrompt('Fix the runtime errors reported below.', input.files)}\n\n${buildRuntimeRepairPrompt(input.diagnostics)}`;
    return this.loop(input.files, prompt, input, true);
  }

  private async loop(
    files: ProjectFiles,
    firstPrompt: string,
    input: { history?: ChatMessage[]; signal?: AbortSignal },
    requireFiles: boolean,
  ): Promise<AgentResult<VerificationOf<V>>> {
    const { provider, verifier, onEvent } = this.options;
    const messages: ChatMessage[] = [
      { role: 'system', content: this.options.systemPrompt ?? SYSTEM_PROMPT },
      ...(input.history ?? []),
      { role: 'user', content: firstPrompt },
    ];
    let working: ProjectFiles = { ...files };
    const changed = new Set<string>();
    const deleted = new Set<string>();
    let diagnostics: Diagnostic[] = [];
    let explanation = '';
    let verification: VerificationOf<V> | undefined;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      input.signal?.throwIfAborted();
      onEvent?.({ type: 'attempt', attempt, maxAttempts: this.maxAttempts, phase: attempt === 1 ? 'generate' : 'repair' });

      let streamed = '';
      const text = await provider.chat(messages, {
        signal: input.signal,
        temperature: this.options.temperature,
        onToken: (delta) => {
          streamed += delta;
          onEvent?.({ type: 'token', attempt, delta, text: streamed });
        },
      });
      messages.push({ role: 'assistant', content: text });
      const parsed = parseResponse(text);
      if (attempt === 1 || parsed.explanation) explanation = parsed.explanation || explanation;

      const touched = Object.keys(parsed.files).length + parsed.deleted.length;
      if (touched === 0) {
        if (attempt === 1 && !requireFiles) {
          return { ok: true, files, changed: [], deleted: [], attempts: 1, diagnostics: [], explanation, conversational: true };
        }
        diagnostics = [{ source: 'build', message: 'No <s9-file> blocks were found in your response. Return the full contents of every file you change.' }];
        onEvent?.({ type: 'diagnostics', attempt, diagnostics });
        messages.push({ role: 'user', content: buildRepairPrompt(diagnostics, attempt, this.maxAttempts) });
        continue;
      }

      working = { ...working, ...parsed.files };
      for (const path of parsed.deleted) delete working[path];
      for (const path of Object.keys(parsed.files)) {
        changed.add(path);
        deleted.delete(path);
      }
      for (const path of parsed.deleted) {
        deleted.add(path);
        changed.delete(path);
      }
      onEvent?.({ type: 'files', attempt, changed: Object.keys(parsed.files), deleted: parsed.deleted });

      input.signal?.throwIfAborted();
      onEvent?.({ type: 'verifying', attempt });
      verification = (await verifier.verify(working)) as VerificationOf<V>;
      if (verification.ok) {
        return {
          ok: true,
          files: working,
          changed: [...changed].filter((p) => files[p] !== working[p]),
          deleted: [...deleted].filter((p) => p in files),
          attempts: attempt,
          diagnostics: [],
          explanation,
          verification,
          conversational: false,
        };
      }
      diagnostics = verification.diagnostics;
      onEvent?.({ type: 'diagnostics', attempt, diagnostics });
      messages.push({ role: 'user', content: buildRepairPrompt(diagnostics, attempt, this.maxAttempts) });
    }

    return {
      ok: false,
      files: working,
      changed: [...changed],
      deleted: [...deleted],
      attempts: this.maxAttempts,
      diagnostics,
      explanation,
      verification,
      conversational: false,
    };
  }
}
