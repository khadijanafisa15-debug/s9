import { describe, expect, it, vi } from 'vitest';
import { GitHubError, pushToGitHub } from '../src/lib/github';

type Route = [method: string, path: string, status: number, body: unknown];

function mockGitHub(routes: Route[]) {
  const calls: { method: string; path: string; body?: unknown; auth?: string }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = String(url).replace('https://api.github.com', '');
    const method = init?.method ?? 'GET';
    calls.push({ method, path, body: init?.body ? JSON.parse(init.body as string) : undefined, auth: (init?.headers as Record<string, string>).authorization });
    const index = routes.findIndex(([m, p]) => m === method && p === path);
    if (index < 0) return new Response(JSON.stringify({ message: `unexpected ${method} ${path}` }), { status: 500 });
    const [, , status, body] = routes.splice(index, 1)[0]!;
    return new Response(JSON.stringify(body), { status });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

const commitRoutes: Route[] = [
  ['GET', '/repos/octo/app/git/commits/head1', 200, { tree: { sha: 'tree0' } }],
  ['POST', '/repos/octo/app/git/trees', 201, { sha: 'tree1' }],
  ['POST', '/repos/octo/app/git/commits', 201, { sha: 'commit1' }],
  ['PATCH', '/repos/octo/app/git/refs/heads/main', 200, {}],
];

describe('pushToGitHub', () => {
  it('creates a missing repository and commits all files', async () => {
    const { fetch, calls } = mockGitHub([
      ['GET', '/user', 200, { login: 'octo' }],
      ['GET', '/repos/octo/app', 404, { message: 'Not Found' }],
      ['POST', '/user/repos', 201, { default_branch: 'main', html_url: 'https://github.com/octo/app' }],
      ['GET', '/repos/octo/app/git/ref/heads/main', 409, {}],
      ['GET', '/repos/octo/app/git/ref/heads/main', 200, { object: { sha: 'head1' } }],
      ...commitRoutes,
    ]);
    const result = await pushToGitHub({ token: 'tok', repo: 'app', files: { 'src/App.tsx': 'x', 'package.json': '{}' }, fetch, sleep: async () => undefined });
    expect(result).toEqual({ url: 'https://github.com/octo/app', commitSha: 'commit1', created: true });
    expect(calls.every((c) => c.auth === 'Bearer tok')).toBe(true);
    expect(calls.find((c) => c.path === '/user/repos')!.body).toMatchObject({ name: 'app', private: true, auto_init: true });
    expect(calls.find((c) => c.path.endsWith('/git/trees'))!.body).toEqual({
      base_tree: 'tree0',
      tree: [
        { path: 'src/App.tsx', mode: '100644', type: 'blob', content: 'x' },
        { path: 'package.json', mode: '100644', type: 'blob', content: '{}' },
      ],
    });
    expect(calls.find((c) => c.path.endsWith('/git/commits'))!.body).toMatchObject({ tree: 'tree1', parents: ['head1'] });
    expect(calls.at(-1)).toMatchObject({ method: 'PATCH', body: { sha: 'commit1' } });
  });

  it('updates an existing repository', async () => {
    const { fetch, calls } = mockGitHub([
      ['GET', '/repos/octo/app', 200, { default_branch: 'main', html_url: 'https://github.com/octo/app' }],
      ['GET', '/repos/octo/app/git/ref/heads/main', 200, { object: { sha: 'head1' } }],
      ...commitRoutes,
    ]);
    const result = await pushToGitHub({ token: 't', owner: 'octo', repo: 'app', files: { a: 'b' }, fetch });
    expect(result.created).toBe(false);
    expect(calls.some((c) => c.path === '/user')).toBe(false);
  });

  it('validates names and explains auth failures', async () => {
    await expect(pushToGitHub({ token: 't', repo: 'bad name', files: {} })).rejects.toThrow('Repository names');
    const { fetch } = mockGitHub([['GET', '/user', 401, { message: 'Bad credentials' }]]);
    const error = await pushToGitHub({ token: 't', repo: 'app', files: {}, fetch }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitHubError);
    expect((error as GitHubError).message).toMatch(/Bad credentials.*check the token/);
  });
});
