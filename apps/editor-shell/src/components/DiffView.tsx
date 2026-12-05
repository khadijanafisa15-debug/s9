import { diffEdit } from '../lib/diff';
import type { AiProposal } from '../lib/types';

interface Props {
  proposal: AiProposal;
  conflicts: string[];
  onApply(): void;
  onReject(): void;
  onOpen(path: string): void;
}

const STATUS_LABEL: Record<AiProposal['status'], string> = {
  pending: 'Pending review',
  applied: 'Applied',
  rejected: 'Rejected',
  conflict: 'Conflict',
};

export function DiffView({ proposal, conflicts, onApply, onReject, onOpen }: Props) {
  const diffs = proposal.edits.map((e) => diffEdit(e));
  return (
    <article className={`proposal ${proposal.status}`} aria-label={proposal.title}>
      <header>
        <h3>{proposal.title}</h3>
        <span className={`pill ${proposal.status}`}>{STATUS_LABEL[proposal.status]}</span>
      </header>
      {proposal.summary && <p className="muted">{proposal.summary}</p>}
      {proposal.status === 'conflict' && (
        <p className="warning" role="alert">
          The workspace changed since this diff was generated: {conflicts.join(', ')}
        </p>
      )}
      {diffs.map((d) => (
        <section key={d.path} className="file-diff">
          <button className="file-diff-header" onClick={() => onOpen(d.path)} title="Open file">
            <span className={`change ${d.change}`}>{d.change[0].toUpperCase()}</span>
            {d.path}
            <span className="spacer" />
            <span className="add">+{d.additions}</span> <span className="del">−{d.deletions}</span>
          </button>
          <table className="diff" aria-label={`Diff of ${d.path}`}>
            <tbody>
              {d.hunks.map((h) => [
                <tr key={h.header} className="hunk">
                  <td colSpan={3}>{h.header}</td>
                </tr>,
                ...h.lines.map((l, i) => (
                  <tr key={`${h.header}-${i}`} className={l.kind}>
                    <td className="ln">{l.oldLine ?? ''}</td>
                    <td className="ln">{l.newLine ?? ''}</td>
                    <td className="code">
                      {l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '}
                      {l.text}
                    </td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </section>
      ))}
      {proposal.status === 'pending' && (
        <footer className="actions">
          <button className="btn primary" onClick={onApply}>
            Apply
          </button>
          <button className="btn" onClick={onReject}>
            Reject
          </button>
        </footer>
      )}
    </article>
  );
}
