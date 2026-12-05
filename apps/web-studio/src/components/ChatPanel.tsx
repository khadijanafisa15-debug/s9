import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Activity, StudioMessage } from '../hooks/useStudio';
import type { Diagnostic } from '@s9/wasm-sandbox/browser';

const SUGGESTIONS = [
  'A kanban board with drag-and-drop columns saved to localStorage',
  'A pomodoro timer with session stats and a dark theme',
  'A landing page for a coffee subscription startup',
  'An expense tracker with categories and a monthly chart',
];

interface Props {
  messages: StudioMessage[];
  activity: Activity;
  busy: boolean;
  ready: boolean;
  runtimeErrors: Diagnostic[];
  onSend: (prompt: string) => void;
  onStop: () => void;
  onFixRuntime: () => void;
  onOpenSettings: () => void;
  onOpenFile: (path: string) => void;
}

export function formatDiagnostic(d: Diagnostic): string {
  const where = d.file ? `${d.file}${d.line ? `:${d.line}${d.column ? `:${d.column}` : ''}` : ''} ` : '';
  return `${where}${d.message}`;
}

function phaseLabel(a: Activity): string {
  const round = a.maxAttempts > 1 ? ` (attempt ${a.attempt}/${a.maxAttempts})` : '';
  switch (a.phase) {
    case 'generating':
      return a.writing ? `Writing ${a.writing}…` : 'Thinking…';
    case 'repairing':
      return a.writing ? `Self-correcting ${a.writing}…${round}` : `Self-correcting build errors…${round}`;
    case 'verifying':
      return a.stage === 'runtime' ? `Smoke-testing in sandbox…${round}` : `Type-checking & building in sandbox…${round}`;
    default:
      return '';
  }
}

export function ChatPanel({ messages, activity, busy, ready, runtimeErrors, onSend, onStop, onFixRuntime, onOpenSettings, onOpenFile }: Props) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, activity.draft, activity.phase]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || !draft.trim()) return;
    if (!ready) return onOpenSettings();
    onSend(draft);
    setDraft('');
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  };

  return (
    <section className="chat" aria-label="Prompt builder">
      <div className="chat-messages" ref={listRef} aria-live="polite">
        {messages.length === 0 && (
          <div className="welcome">
            <h1>What do you want to build?</h1>
            <p>Describe an app. S9 writes React + Tailwind, type-checks and builds it in your browser, fixes its own errors, then updates the preview.</p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="suggestion" onClick={() => setDraft(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <article key={m.id} className={`msg msg-${m.role}${m.error ? ' msg-error' : ''}`}>
            <div className="msg-body">{m.content}</div>
            {m.changed && m.changed.length + (m.deleted?.length ?? 0) > 0 && (
              <div className="msg-files">
                {m.changed.map((p) => (
                  <button key={p} className="file-pill" onClick={() => onOpenFile(p)}>
                    {p}
                  </button>
                ))}
                {m.deleted?.map((p) => (
                  <span key={p} className="file-pill file-pill-del">
                    {p}
                  </span>
                ))}
              </div>
            )}
            {m.attempts !== undefined && m.attempts > 1 && !m.error && <div className="msg-meta">Self-healed in {m.attempts} attempts</div>}
            {m.diagnostics && m.diagnostics.length > 0 && (
              <details className="msg-diagnostics">
                <summary>{m.diagnostics.length} remaining error(s)</summary>
                <pre>{m.diagnostics.slice(0, 8).map(formatDiagnostic).join('\n')}</pre>
              </details>
            )}
          </article>
        ))}
        {busy && (
          <article className="msg msg-assistant msg-pending">
            {activity.draft && <div className="msg-body">{activity.draft}</div>}
            <div className="activity">
              <span className="spinner" aria-hidden />
              <span>{phaseLabel(activity)}</span>
            </div>
            {activity.completed.length > 0 && (
              <div className="msg-files">
                {activity.completed.map((p) => (
                  <span key={p} className="file-pill">
                    ✓ {p}
                  </span>
                ))}
              </div>
            )}
          </article>
        )}
      </div>

      {runtimeErrors.length > 0 && !busy && (
        <div className="runtime-banner" role="alert">
          <div>
            <strong>Runtime error in preview</strong>
            <pre>{runtimeErrors[0]!.message.split('\n')[0]}</pre>
          </div>
          <button className="btn btn-primary btn-sm" onClick={onFixRuntime}>
            Auto-fix
          </button>
        </div>
      )}

      <form className="composer" onSubmit={submit}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          placeholder={ready ? 'Describe an app or a change…' : 'Add an API key in settings (or use local Ollama) to start…'}
          aria-label="Prompt"
          rows={3}
        />
        <div className="composer-actions">
          <span className="hint">Enter to send · Shift+Enter for newline</span>
          {busy ? (
            <button type="button" className="btn btn-danger" onClick={onStop}>
              Stop
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={!draft.trim()}>
              {ready ? 'Send' : 'Set up model'}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
