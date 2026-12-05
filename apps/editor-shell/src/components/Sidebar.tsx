import { useState } from 'react';
import { conflicts } from '../lib/workspace';
import type { AiProposal, Files, VerificationReport } from '../lib/types';
import { DiffView } from './DiffView';
import { VerificationLog } from './VerificationLog';

type Tab = 'diffs' | 'verification';

interface Props {
  files: Files;
  proposals: AiProposal[];
  report: VerificationReport | null;
  onApply(id: string): void;
  onReject(id: string): void;
  onReport(report: VerificationReport): void;
  onOpen(path: string): void;
}

export function Sidebar({ files, proposals, report, onApply, onReject, onReport, onOpen }: Props) {
  const [tab, setTab] = useState<Tab>('diffs');
  const pending = proposals.filter((p) => p.status === 'pending').length;
  return (
    <aside className="panel sidebar" aria-label="AI panel">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'diffs'} onClick={() => setTab('diffs')}>
          AI diffs {pending > 0 && <span className="count">{pending}</span>}
        </button>
        <button role="tab" aria-selected={tab === 'verification'} onClick={() => setTab('verification')}>
          Verification
          {report && <span className={`status-dot ${report.status}`} aria-label={report.status} />}
        </button>
      </div>
      <div className="sidebar-body" role="tabpanel">
        {tab === 'diffs' ? (
          proposals.length ? (
            [...proposals].reverse().map((p) => (
              <DiffView
                key={p.id}
                proposal={p}
                conflicts={conflicts(files, p)}
                onApply={() => onApply(p.id)}
                onReject={() => onReject(p.id)}
                onOpen={onOpen}
              />
            ))
          ) : (
            <p className="muted">No AI changes proposed yet.</p>
          )
        ) : (
          <VerificationLog report={report} onReport={onReport} onOpen={onOpen} />
        )}
      </div>
    </aside>
  );
}
