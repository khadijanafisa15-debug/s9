import type { AiProposal, Files, VerificationReport } from './types';

export interface WorkspaceState {
  files: Files;
  /** Last saved content, used for dirty tracking. */
  saved: Files;
  openPath: string | null;
  proposals: AiProposal[];
  report: VerificationReport | null;
}

export type WorkspaceAction =
  | { type: 'open'; path: string }
  | { type: 'edit'; path: string; content: string }
  | { type: 'save'; path?: string }
  | { type: 'propose'; proposal: AiProposal }
  | { type: 'apply'; id: string }
  | { type: 'reject'; id: string }
  | { type: 'report'; report: VerificationReport | null };

export function initWorkspace(
  files: Files,
  extra: Partial<Omit<WorkspaceState, 'files' | 'saved'>> = {},
): WorkspaceState {
  const first = Object.keys(files).sort()[0] ?? null;
  return { files, saved: files, openPath: first, proposals: [], report: null, ...extra };
}

export function isDirty(state: WorkspaceState, path: string): boolean {
  return state.files[path] !== state.saved[path];
}

/** Paths whose current content no longer matches what a proposal expects. */
export function conflicts(files: Files, proposal: AiProposal): string[] {
  return proposal.edits
    .filter((e) => (files[e.path] ?? null) !== e.before)
    .map((e) => e.path);
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'open':
      return action.path in state.files ? { ...state, openPath: action.path } : state;
    case 'edit':
      return { ...state, files: { ...state.files, [action.path]: action.content } };
    case 'save': {
      if (!action.path) return { ...state, saved: state.files };
      if (!(action.path in state.files)) return state;
      return { ...state, saved: { ...state.saved, [action.path]: state.files[action.path] } };
    }
    case 'propose':
      return {
        ...state,
        proposals: [...state.proposals.filter((p) => p.id !== action.proposal.id), action.proposal],
      };
    case 'apply': {
      const proposal = state.proposals.find((p) => p.id === action.id);
      if (!proposal || proposal.status !== 'pending') return state;
      if (conflicts(state.files, proposal).length) {
        return setStatus(state, action.id, 'conflict');
      }
      const files = { ...state.files };
      const saved = { ...state.saved };
      for (const edit of proposal.edits) {
        if (edit.after === null) {
          delete files[edit.path];
          delete saved[edit.path];
        } else {
          files[edit.path] = edit.after;
          saved[edit.path] = edit.after;
        }
      }
      const openPath =
        state.openPath && state.openPath in files
          ? state.openPath
          : (proposal.edits.find((e) => e.after !== null)?.path ?? Object.keys(files).sort()[0] ?? null);
      return { ...setStatus(state, action.id, 'applied'), files, saved, openPath };
    }
    case 'reject':
      return setStatus(state, action.id, 'rejected');
    case 'report':
      return { ...state, report: action.report };
  }
}

function setStatus(state: WorkspaceState, id: string, status: AiProposal['status']): WorkspaceState {
  return { ...state, proposals: state.proposals.map((p) => (p.id === id ? { ...p, status } : p)) };
}
