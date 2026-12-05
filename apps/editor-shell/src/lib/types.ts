export type Files = Record<string, string>;

/** One file edit proposed by an AI agent. `before`/`after` of `null` mean "absent". */
export interface FileEdit {
  path: string;
  before: string | null;
  after: string | null;
}

export type ProposalStatus = 'pending' | 'applied' | 'rejected' | 'conflict';

export interface AiProposal {
  id: string;
  title: string;
  summary?: string;
  edits: FileEdit[];
  status: ProposalStatus;
}

/** Mirrors `s9_verify.VerificationReport.to_dict()` from packages/verification-runner. */
export type CheckStatus = 'passed' | 'failed' | 'error' | 'timeout' | 'skipped';

export interface Failure {
  message: string;
  file?: string | null;
  line?: number | null;
  column?: number | null;
  rule?: string | null;
  test?: string | null;
  stacktrace?: string | null;
}

export interface CheckResult {
  check: string;
  status: CheckStatus;
  ok: boolean;
  command: string[];
  returncode?: number | null;
  duration_s: number;
  summary: string;
  failures: Failure[];
  stdout?: string;
  stderr?: string;
}

export interface VerificationReport {
  ok: boolean;
  status: CheckStatus;
  root: string;
  duration_s: number;
  results: CheckResult[];
}
