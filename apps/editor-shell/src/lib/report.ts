import type { CheckResult, CheckStatus, VerificationReport } from './types';

const STATUSES: CheckStatus[] = ['passed', 'failed', 'error', 'timeout', 'skipped'];

export class ReportError extends Error {}

/** Validate a JSON verification report (output of `s9-verify` / `VerificationReport.to_dict()`). */
export function parseReport(input: string | unknown): VerificationReport {
  let data: unknown = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch {
      throw new ReportError('Report is not valid JSON');
    }
  }
  if (!isObject(data) || !Array.isArray(data.results)) {
    throw new ReportError('Report must be an object with a "results" array');
  }
  const results = data.results.map((r, i): CheckResult => {
    if (!isObject(r) || typeof r.check !== 'string' || !STATUSES.includes(r.status as CheckStatus)) {
      throw new ReportError(`Result #${i + 1} needs a "check" name and a valid "status"`);
    }
    const status = r.status as CheckStatus;
    return {
      check: r.check,
      status,
      ok: typeof r.ok === 'boolean' ? r.ok : status === 'passed' || status === 'skipped',
      command: Array.isArray(r.command) ? r.command.map(String) : [],
      returncode: typeof r.returncode === 'number' ? r.returncode : null,
      duration_s: typeof r.duration_s === 'number' ? r.duration_s : 0,
      summary: typeof r.summary === 'string' ? r.summary : '',
      failures: Array.isArray(r.failures)
        ? r.failures.filter(isObject).map((f) => ({ ...f, message: String(f.message ?? '') }))
        : [],
      stdout: typeof r.stdout === 'string' ? r.stdout : undefined,
      stderr: typeof r.stderr === 'string' ? r.stderr : undefined,
    };
  });
  const ok = results.every((r) => r.ok);
  return {
    ok: typeof data.ok === 'boolean' ? data.ok : ok,
    status: STATUSES.includes(data.status as CheckStatus)
      ? (data.status as CheckStatus)
      : ok ? 'passed' : 'failed',
    root: typeof data.root === 'string' ? data.root : '',
    duration_s: typeof data.duration_s === 'number' ? data.duration_s : 0,
    results,
  };
}

export function summarize(report: VerificationReport): string {
  const counts = new Map<CheckStatus, number>();
  for (const r of report.results) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  const parts = STATUSES.filter((s) => counts.get(s)).map((s) => `${counts.get(s)} ${s}`);
  return parts.length ? parts.join(' · ') : 'no checks ran';
}

export function formatLocation(f: { file?: string | null; line?: number | null; column?: number | null }) {
  if (!f.file) return '';
  return [f.file, f.line, f.line != null ? f.column : null].filter((x) => x != null).join(':');
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
