import { useRef, type KeyboardEvent } from 'react';
import { languageOf } from '../lib/tree';

interface Props {
  path: string | null;
  content: string;
  dirty: boolean;
  onChange(content: string): void;
  onSave(): void;
}

const INDENT = '  ';

export function EditorPane({ path, content, dirty, onChange, onSave }: Props) {
  const gutter = useRef<HTMLDivElement>(null);
  if (path === null) {
    return (
      <section className="panel editor empty" aria-label="Code editor">
        <p className="muted">Select a file to start editing.</p>
      </section>
    );
  }
  const lineCount = content.split('\n').length;

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const el = e.currentTarget;
      const { selectionStart: start, selectionEnd: end } = el;
      onChange(content.slice(0, start) + INDENT + content.slice(end));
      requestAnimationFrame(() => el.setSelectionRange(start + INDENT.length, start + INDENT.length));
    }
  }

  return (
    <section className="panel editor" aria-label="Code editor">
      <header className="editor-tabs">
        <span className="tab active">
          {path}
          {dirty && <span className="dot" aria-label="unsaved changes" />}
        </span>
        <span className="spacer" />
        <span className="muted">{languageOf(path)}</span>
        <button className="btn small" disabled={!dirty} onClick={onSave}>
          Save
        </button>
      </header>
      <div className="editor-body">
        <div className="gutter" ref={gutter} aria-hidden>
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <textarea
          aria-label={`Contents of ${path}`}
          spellCheck={false}
          value={content}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onScroll={(e) => {
            if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
          }}
        />
      </div>
      <footer className="statusbar">
        {lineCount} lines · {dirty ? 'unsaved' : 'saved'} · Ctrl+S to save
      </footer>
    </section>
  );
}
