import { useMemo, useReducer } from 'react';
import { EditorPane } from './components/EditorPane';
import { FileTree } from './components/FileTree';
import { Sidebar } from './components/Sidebar';
import type { AiProposal, Files, VerificationReport } from './lib/types';
import { initWorkspace, isDirty, workspaceReducer } from './lib/workspace';
import { sampleFiles, sampleProposals, sampleReport } from './sample';

export interface AppProps {
  files?: Files;
  proposals?: AiProposal[];
  report?: VerificationReport | null;
}

export default function App({
  files = sampleFiles,
  proposals = sampleProposals,
  report = sampleReport,
}: AppProps) {
  const [state, dispatch] = useReducer(workspaceReducer, undefined, () =>
    initWorkspace(files, { proposals, report }),
  );
  const paths = useMemo(() => Object.keys(state.files), [state.files]);
  const dirty = useMemo(() => new Set(paths.filter((p) => isDirty(state, p))), [paths, state]);
  const changed = useMemo(
    () =>
      new Set(
        state.proposals.filter((p) => p.status === 'pending').flatMap((p) => p.edits.map((e) => e.path)),
      ),
    [state.proposals],
  );
  const open = (path: string) => dispatch({ type: 'open', path });
  const openPath = state.openPath;

  return (
    <div className="app">
      <header className="topbar">
        <span className="logo">S9</span>
        <span className="title">Editor</span>
        <span className="spacer" />
        <span className="muted">
          {paths.length} files{dirty.size ? ` · ${dirty.size} unsaved` : ''}
        </span>
        <button className="btn small" disabled={!dirty.size} onClick={() => dispatch({ type: 'save' })}>
          Save all
        </button>
      </header>
      <main className="layout">
        <FileTree paths={paths} openPath={openPath} dirty={dirty} changed={changed} onOpen={open} />
        <EditorPane
          path={openPath}
          content={openPath ? state.files[openPath] : ''}
          dirty={openPath ? dirty.has(openPath) : false}
          onChange={(content) => openPath && dispatch({ type: 'edit', path: openPath, content })}
          onSave={() => openPath && dispatch({ type: 'save', path: openPath })}
        />
        <Sidebar
          files={state.files}
          proposals={state.proposals}
          report={state.report}
          onApply={(id) => dispatch({ type: 'apply', id })}
          onReject={(id) => dispatch({ type: 'reject', id })}
          onReport={(r) => dispatch({ type: 'report', report: r })}
          onOpen={open}
        />
      </main>
    </div>
  );
}
