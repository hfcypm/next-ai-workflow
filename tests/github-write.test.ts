// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as previewGitHubChanges } from '../app/api/coding/github/preview/route';
import { POST as applyGitHubChanges } from '../app/api/coding/github/apply/route';

const repositoryUrl = 'https://github.com/acme/demo';
const baseSha = 'a'.repeat(40);
const newSha = 'b'.repeat(40);

function request(url: string, body: unknown) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
}

function stubGitHubApi() {
  const oldContent = 'export const title = "Old";\n';
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method || 'GET';
    if (url.endsWith('/repos/acme/demo')) {
      return jsonResponse({
        full_name: 'acme/demo',
        html_url: repositoryUrl,
        default_branch: 'main',
        permissions: { push: true },
      });
    }
    if (url.endsWith('/repos/acme/demo/branches/main')) {
      return jsonResponse({ commit: { sha: baseSha, commit: { tree: { sha: 'tree-base' } } } });
    }
    if (url.includes('/git/trees/tree-base?recursive=1')) {
      return jsonResponse({ tree: [{ path: 'src/title.ts', mode: '100644', type: 'blob', sha: 'blob-old', size: Buffer.byteLength(oldContent) }] });
    }
    if (url.endsWith('/git/blobs/blob-old')) {
      return jsonResponse({ encoding: 'base64', content: Buffer.from(oldContent).toString('base64'), size: Buffer.byteLength(oldContent) });
    }
    if (method === 'POST' && url.endsWith('/git/trees')) return jsonResponse({ sha: 'tree-new' });
    if (method === 'POST' && url.endsWith('/git/commits')) return jsonResponse({ sha: newSha, html_url: 'https://github.com/acme/demo/commit/new' });
    if (method === 'POST' && url.endsWith('/git/refs')) return jsonResponse({ ref: 'refs/heads/flowforge/ai-test' }, 201);
    return jsonResponse({ message: `Unexpected request ${method} ${url}` }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('remote GitHub code changes', () => {
  it('previews remote diffs and reports branch-write capability without pushing', async () => {
    vi.stubEnv('ENABLE_GITHUB_REPOSITORY_WRITES', 'true');
    vi.stubEnv('GITHUB_TOKEN', 'fixture-token');
    const fetchMock = stubGitHubApi();

    const response = await previewGitHubChanges(request('http://localhost/api/coding/github/preview', {
      repositoryUrl,
      changes: [{ path: 'src/title.ts', content: 'export const title = "New";\n', reason: 'Update title' }],
    }));
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.canPush).toBe(true);
    expect(result.defaultBranch).toBe('main');
    expect(result.baseCommitSha).toBe(baseSha);
    expect(result.files[0].diff).toContain('-export const title = "Old";');
    expect(result.files[0].diff).toContain('+export const title = "New";');
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('pushes the reviewed tree as a new branch, never the default branch', async () => {
    vi.stubEnv('ENABLE_GITHUB_REPOSITORY_WRITES', 'true');
    vi.stubEnv('GITHUB_TOKEN', 'fixture-token');
    const fetchMock = stubGitHubApi();

    const response = await applyGitHubChanges(request('http://localhost/api/coding/github/apply', {
      repositoryUrl,
      baseCommitSha: baseSha,
      changes: [{ path: 'src/title.ts', content: 'export const title = "New";\n' }],
    }));
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.branch).toMatch(/^flowforge\/ai-/);
    expect(result.branchUrl).toContain('/tree/flowforge/ai-');
    expect(result.applied).toEqual(['src/title.ts']);
    const refCall = fetchMock.mock.calls.find((call) => String(call[0]).endsWith('/git/refs'));
    expect(refCall).toBeDefined();
    expect(JSON.parse(String(refCall?.[1]?.body)).ref).toMatch(/^refs\/heads\/flowforge\/ai-/);
  });

  it('rejects remote writes unless the server opt-in and token are present', async () => {
    vi.stubEnv('ENABLE_GITHUB_REPOSITORY_WRITES', 'false');
    vi.stubEnv('GITHUB_TOKEN', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await applyGitHubChanges(request('http://localhost/api/coding/github/apply', {
      repositoryUrl,
      baseCommitSha: baseSha,
      changes: [{ path: 'src/title.ts', content: 'changed' }],
    }));

    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects traversal and secret files before making GitHub requests', async () => {
    vi.stubEnv('ENABLE_GITHUB_REPOSITORY_WRITES', 'true');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await previewGitHubChanges(request('http://localhost/api/coding/github/preview', {
      repositoryUrl,
      changes: [{ path: '../.env', content: 'SECRET=bad' }],
    }));

    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
