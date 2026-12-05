import { useRef, useState } from 'react';
import { formatLocation, parseReport, ReportError, summarize } from '../lib/report';
import type { CheckResult, VerificationReport } from '../lib/types';

interface Props {
  report: VerificationReport | null;
  onReport(report: VerificationReport): void;
  onOpen(path: string): void;
}

export function VerificationLog({ report, onReport, onOpen }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(file: File) {
    try {
      onReport(parseReport(await readText(file)));
      setError(null);
    } catch (e) {
      setError(e instanceof ReportError ? e.message : String(e));
    }
  }

  return (
    <div className="verification">
      <div className="verification-toolbar">
        {report ? (
          <span className={`pill ${report.status}`} data-testid="overall-status">
            {report.ok ? 'All checks passed' : 'Verification failed'}
          </span>
        ) : (
          <span className="muted">No verification run yet</span>
        )}
        <span className="spacer" />
        <button className="btn small" onClick={() => input.current?.click()}>
          Import report…
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          aria-label="Verification report file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void load(file);
            e.target.value = '';
          }}
        />
      </div>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      {report && (
        <>
          <p className="muted">
            {summarize(report)} · {report.duration_s.toFixed(2)}s
          </p>
          <ul className="checks">
            {report.results.map((r) => (
              <CheckItem key={r.check} result={r} onOpen={onOpen} />
            ))}
          </ul>
        </>
      )}
      {!report && (
        <p className="muted hint">
          Run <code>s9-verify --changed &lt;files&gt;</code> and import the JSON output.
        </p>
      )}
    </div>
  );
}

function CheckItem({ result, onOpen }: { result: CheckResult; onOpen(path: string): void }) {
  const [open, setOpen] = useState(!result.ok);
  return (
    <li className={`check ${result.status}`}>
      <button className="check-header" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={`status-icon ${result.status}`} aria-hidden>
          {result.ok ? '✓' : result.status === 'timeout' ? '⏱' : '✕'}
        </span>
        <strong>{result.check}</strong>
        <span className="muted">{result.summary}</span>
        <span className="spacer" />
        <span className="muted">{result.duration_s.toFixed(2)}s</span>
      </button>
      {open && (
        <div className="check-body">
          {result.command.length > 0 && <code className="command">$ {result.command.join(' ')}</code>}
          {result.failures.map((f, i) => (
            <div key={i} className="failure">
              <div className="failure-head">
                {f.file && (
                  <button className="link" onClick={() => onOpen(f.file!)}>
                    {formatLocation(f)}
                  </button>
                )}
                {f.rule && <span className="rule">{f.rule}</span>}
                {f.test && <span className="test">{f.test}</span>}
              </div>
              <p className="failure-message">{f.message}</p>
              {f.stacktrace && (
                <details>
                  <summary>Stack trace</summary>
                  <pre>{f.stacktrace}</pre>
                </details>
              )}
            </div>
          ))}
          {result.failures.length === 0 && <p className="muted">No issues.</p>}
        </div>
      )}
    </li>
  );
}

function readText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
