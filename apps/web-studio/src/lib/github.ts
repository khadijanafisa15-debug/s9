import type { ProjectFiles } from '@s9/wasm-sandbox/browser';

export interface GitHubPushOptions {
  token: string;
  repo: string;
  files: ProjectFiles;
  message?: string;
  private?: boolean;
  /** Owner (user or org). Defaults to the token's user. */
  owner?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface GitHubPushResult {
  url: string;
  commitSha: string;
  created: boolean;
}

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'GitHubError';
  }
}

const API = 'https://api.github.com';

/**
 * Pushes the project to GitHub straight from the browser with the Git Data API:
 * create repo (auto-init) if missing → tree on top of the branch head → commit → move the ref.
 */
export async function pushToGitHub(options: GitHubPushOptions): Promise<GitHubPushResult> {
  const fetchImpl = options.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const repoName = options.repo.trim();
  if (!/^[\w.-]{1,100}$/.test(repoName)) throw new GitHubError('Repository names may only contain letters, numbers, ".", "-" and "_".');

  const gh = async <T>(method: string, path: string, body?: unknown, allow: number[] = []): Promise<{ status: number; data: T }> => {
    const response = await fetchImpl(`${API}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${options.token}`,
        'x-github-api-version': '2022-11-28',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await response.json().catch(() => ({}))) as T & { message?: string };
    if (!response.ok && !allow.includes(response.status)) {
      const hint = response.status === 401 ? ' (check the token)' : response.status === 403 || response.status === 404 ? ' (token needs the "repo" scope / Contents write access)' : '';
      throw new GitHubError(`GitHub ${method} ${path} failed: ${data.message ?? response.status}${hint}`, response.status);
    }
    return { status: response.status, data };
  };

  const owner = options.owner ?? (await gh<{ login: string }>('GET', '/user')).data.login;
  let created = false;
  let repo = await gh<{ default_branch: string; html_url: string }>('GET', `/repos/${owner}/${repoName}`, undefined, [404]);
  if (repo.status === 404) {
    const path = options.owner ? `/orgs/${owner}/repos` : '/user/repos';
    repo = await gh('POST', path, { name: repoName, private: options.private ?? true, auto_init: true, description: 'Built with S9' });
    created = true;
  }
  const branch = repo.data.default_branch || 'main';

  let head: { object: { sha: string } } | undefined;
  for (let attempt = 0; attempt < 5 && !head; attempt++) {
    const ref = await gh<{ object: { sha: string } }>('GET', `/repos/${owner}/${repoName}/git/ref/heads/${branch}`, undefined, [404, 409]);
    if (ref.status === 200) head = ref.data;
    else await sleep(800 * (attempt + 1));
  }
  if (!head) throw new GitHubError(`Branch "${branch}" not found. Initialise the repository with a first commit and try again.`);

  const parent = await gh<{ tree: { sha: string } }>('GET', `/repos/${owner}/${repoName}/git/commits/${head.object.sha}`);
  const tree = await gh<{ sha: string }>('POST', `/repos/${owner}/${repoName}/git/trees`, {
    base_tree: parent.data.tree.sha,
    tree: Object.entries(options.files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
  });
  const commit = await gh<{ sha: string }>('POST', `/repos/${owner}/${repoName}/git/commits`, {
    message: options.message ?? 'Update from S9 Studio',
    tree: tree.data.sha,
    parents: [head.object.sha],
  });
  await gh('PATCH', `/repos/${owner}/${repoName}/git/refs/heads/${branch}`, { sha: commit.data.sha });
  return { url: repo.data.html_url, commitSha: commit.data.sha, created };
}
