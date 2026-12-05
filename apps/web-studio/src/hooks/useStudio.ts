import { SelfHealingAgent, streamExplanation, streamProgress, type AgentEvent, type AgentResult, type ChatMessage } from '@s9/self-healing-agent';
import { STARTER_FILES, type Diagnostic, type ProjectFiles } from '@s9/wasm-sandbox/browser';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { StudioDeps } from '../lib/deps';
import type { StudioVerification } from '../lib/sandbox';
import type { StudioSettings } from '../lib/settings';
import { browserStore, readJson } from '../lib/storage';

export type Phase = 'idle' | 'booting' | 'generating' | 'verifying' | 'repairing';

export interface StudioMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** Self-correction rounds used (assistant only). */
  attempts?: number;
  changed?: string[];
  deleted?: string[];
  error?: boolean;
  diagnostics?: Diagnostic[];
}

export interface Preview {
  html?: string;
  url?: string;
  version: number;
  durationMs?: number;
}

export interface Activity {
  phase: Phase;
  attempt: number;
  maxAttempts: number;
  writing?: string;
  completed: string[];
  draft: string;
  stage?: 'typecheck' | 'build' | 'runtime';
}

interface SavedProject {
  name: string;
  files: ProjectFiles;
  messages: StudioMessage[];
}

const PROJECT_KEY = 's9.project.v1';
const IDLE: Activity = { phase: 'idle', attempt: 0, maxAttempts: 0, completed: [], draft: '' };
let idCounter = 0;
const uid = () => `${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

export function historyFor(messages: StudioMessage[], limit = 8): ChatMessage[] {
  return messages
    .filter((m) => !m.error && m.content.trim())
    .slice(-limit)
    .map((m) => ({ role: m.role, content: m.content }));
}

export function useStudio(deps: StudioDeps, settings: StudioSettings, initial?: { name: string; files: ProjectFiles }) {
  const store = useMemo(() => browserStore(), []);
  const saved = useMemo(() => (initial ? undefined : readJson<SavedProject>(store, PROJECT_KEY)), [initial, store]);
  const [name, setName] = useState(initial?.name ?? saved?.name ?? 'My S9 App');
  const [files, setFiles] = useState<ProjectFiles>(initial?.files ?? saved?.files ?? STARTER_FILES);
  const [baseline, setBaseline] = useState<ProjectFiles>(initial?.files ?? saved?.files ?? STARTER_FILES);
  const [messages, setMessages] = useState<StudioMessage[]>(saved?.messages ?? []);
  const [preview, setPreview] = useState<Preview>({ version: 0 });
  const [activity, setActivity] = useState<Activity>({ ...IDLE, phase: 'booting' });
  const [runtimeErrors, setRuntimeErrors] = useState<Diagnostic[]>([]);
  const [bootError, setBootError] = useState<Diagnostic[]>([]);
  const abortRef = useRef<AbortController | undefined>(undefined);
  const filesRef = useRef(files);
  filesRef.current = files;

  useEffect(() => {
    store.setItem(PROJECT_KEY, JSON.stringify({ name, files, messages: messages.slice(-50) } satisfies SavedProject));
  }, [name, files, messages, store]);

  const verifier = useMemo(
    () => deps.createVerifier({ runtime: settings.runtime, title: name, onStage: (stage) => setActivity((a) => ({ ...a, stage })) }),
    [deps, settings.runtime, name],
  );

  const showVerified = useCallback((verification: StudioVerification | undefined) => {
    if (!verification) return;
    setRuntimeErrors([]);
    setPreview((p) => ({ html: verification.html, url: verification.url, version: p.version + 1, durationMs: verification.durationMs }));
  }, []);

  // Initial (or runtime-switch) build of the current project.
  useEffect(() => {
    let cancelled = false;
    setActivity({ ...IDLE, phase: 'booting' });
    verifier
      .verify(filesRef.current)
      .then((v) => {
        if (cancelled) return;
        setBootError(v.ok ? [] : v.diagnostics);
        if (v.html || v.url) showVerified(v);
      })
      .catch((error: unknown) => !cancelled && setBootError([{ source: 'build', message: error instanceof Error ? error.message : String(error) }]))
      .finally(() => !cancelled && setActivity(IDLE));
    return () => {
      cancelled = true;
    };
  }, [verifier, showVerified]);

  const onAgentEvent = useCallback((event: AgentEvent) => {
    setActivity((a) => {
      switch (event.type) {
        case 'attempt':
          return { ...a, phase: event.phase === 'repair' ? 'repairing' : 'generating', attempt: event.attempt, maxAttempts: event.maxAttempts, writing: undefined, completed: [], draft: '', stage: undefined };
        case 'token': {
          const progress = streamProgress(event.text);
          return { ...a, writing: progress.writing, completed: progress.completed, draft: event.attempt === 1 ? streamExplanation(event.text) : a.draft };
        }
        case 'verifying':
          return { ...a, phase: 'verifying', writing: undefined, stage: 'typecheck' };
        default:
          return a;
      }
    });
  }, []);

  const runAgent = useCallback(
    async (userText: string | undefined, task: (agent: SelfHealingAgent<typeof verifier>, signal: AbortSignal) => Promise<AgentResult<StudioVerification>>) => {
      if (abortRef.current) return;
      const controller = new AbortController();
      abortRef.current = controller;
      if (userText) setMessages((m) => [...m, { id: uid(), role: 'user', content: userText }]);
      setActivity({ ...IDLE, phase: 'generating', attempt: 1, maxAttempts: settings.maxAttempts });
      const before = filesRef.current;
      try {
        const agent = new SelfHealingAgent({ provider: deps.createProvider(settings), verifier, maxAttempts: settings.maxAttempts, onEvent: onAgentEvent });
        const result = await task(agent, controller.signal);
        if (result.ok && !result.conversational) {
          setBaseline(before);
          setFiles(result.files);
          showVerified(result.verification);
        }
        setMessages((m) => [
          ...m,
          {
            id: uid(),
            role: 'assistant',
            content: result.ok ? result.explanation || (result.conversational ? '' : 'Done — preview updated.') : `I couldn't get a clean build after ${result.attempts} attempts, so the preview was left unchanged.`,
            attempts: result.attempts,
            changed: result.ok ? result.changed : undefined,
            deleted: result.ok ? result.deleted : undefined,
            error: !result.ok,
            diagnostics: result.ok ? undefined : result.diagnostics,
          },
        ]);
      } catch (error) {
        const aborted = controller.signal.aborted;
        setMessages((m) => [...m, { id: uid(), role: 'assistant', content: aborted ? 'Stopped.' : error instanceof Error ? error.message : String(error), error: !aborted }]);
      } finally {
        abortRef.current = undefined;
        setActivity(IDLE);
      }
    },
    [deps, settings, verifier, onAgentEvent, showVerified],
  );

  const send = useCallback(
    (prompt: string) => {
      const text = prompt.trim();
      if (!text) return;
      const history = historyFor(messages);
      void runAgent(text, (agent, signal) => agent.run({ prompt: text, files: filesRef.current, history, signal }));
    },
    [messages, runAgent],
  );

  const fixRuntimeErrors = useCallback(() => {
    const diagnostics = runtimeErrors;
    if (!diagnostics.length) return;
    void runAgent('Fix the runtime errors in the preview.', (agent, signal) => agent.repair({ files: filesRef.current, diagnostics, history: historyFor(messages), signal }));
  }, [runtimeErrors, messages, runAgent]);

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const reportRuntimeError = useCallback((d: Diagnostic) => setRuntimeErrors((errors) => (errors.some((e) => e.message === d.message) ? errors : [...errors, d].slice(-5))), []);

  const editFile = useCallback((path: string, contents: string) => setFiles((f) => ({ ...f, [path]: contents })), []);

  const rebuild = useCallback(async () => {
    setActivity({ ...IDLE, phase: 'verifying', stage: 'typecheck' });
    try {
      const v = await verifier.verify(filesRef.current);
      setBootError(v.ok ? [] : v.diagnostics);
      if (v.ok) showVerified(v);
    } finally {
      setActivity(IDLE);
    }
  }, [verifier, showVerified]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setFiles(STARTER_FILES);
    setBaseline(STARTER_FILES);
    setMessages([]);
    setName('My S9 App');
    filesRef.current = STARTER_FILES;
    void rebuild();
  }, [rebuild]);

  return {
    name,
    setName,
    files,
    baseline,
    messages,
    preview,
    activity,
    busy: activity.phase !== 'idle' && activity.phase !== 'booting',
    runtimeErrors,
    buildErrors: bootError,
    send,
    stop,
    fixRuntimeErrors,
    reportRuntimeError,
    editFile,
    rebuild,
    reset,
  };
}

export type StudioState = ReturnType<typeof useStudio>;
