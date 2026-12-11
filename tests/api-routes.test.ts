// @vitest-environment node
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as scanGitHubRepository } from '../app/api/repositories/github/route';
import { POST as scanLocalRepository } from '../app/api/repositories/scan/route';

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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('GitHub repository inspection API', () => {
  it('accepts the SSH URL, returns safe project context, and redacts credentials', async () => {
    vi.stubEnv('ENABLE_GITHUB_REPOSITORY_SCAN', 'true');
    vi.stubEnv('GITHUB_TOKEN', '');
    const tree = [
      { path: 'README.md', type: 'blob', size: 80 },
      { path: 'app/build.gradle.kts', type: 'blob', size: 100 },
      { path: 'app/src/main/kotlin/MainActivity.kt', type: 'blob', size: 100 },
      { path: 'app/keystore/signing.p12', type: 'blob', size: 42 },
      { path: 'node_modules/example/package.json', type: 'blob', size: 30 },
    ];
    const fileContents: Record<string, string> = {
      'README.md': '# Sample Android app',
      'app/build.gradle.kts': 'android {\n  storePassword = "fixture-password"\n}',
      'app/src/main/kotlin/MainActivity.kt': 'class MainActivity',
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/repos/hfcypm/android-ai-eng-reader')) {
        return jsonResponse({ full_name: 'hfcypm/android-ai-eng-reader', private: false, default_branch: 'main', html_url: 'https://github.com/hfcypm/android-ai-eng-reader' });
      }
      if (url.includes('/git/trees/main?recursive=1')) return jsonResponse({ truncated: false, tree });
      const marker = '/contents/';
      const key = decodeURIComponent(new URL(url).pathname.split(marker)[1] || '');
      const content = fileContents[key];
      if (!content) return jsonResponse({ message: 'Not found' }, 404);
      return jsonResponse({ encoding: 'base64', size: content.length, content: Buffer.from(content).toString('base64') });
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await scanGitHubRepository(request('http://localhost/api/repositories/github', {
      repositoryUrl: 'git@github.com:hfcypm/android-ai-eng-reader.git',
    }));
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.fullName).toBe('hfcypm/android-ai-eng-reader');
    expect(result.defaultBranch).toBe('main');
    expect(result.sensitiveFileCount).toBe(1);
    expect(result.summary).toContain('MainActivity.kt');
    expect(result.summary).toContain('[REDACTED]');
    expect(result.summary).not.toContain('fixture-password');
    expect(result.summary).not.toContain('signing.p12');
    expect(result.summary).not.toContain('node_modules');
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('rejects non-GitHub hosts before making outbound requests', async () => {
    vi.stubEnv('ENABLE_GITHUB_REPOSITORY_SCAN', 'true');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await scanGitHubRepository(request('http://localhost/api/repositories/github', {
      repositoryUrl: 'https://github.com.evil.example/owner/repo',
    }));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires explicit server-side opt-in', async () => {
    vi.stubEnv('ENABLE_GITHUB_REPOSITORY_SCAN', 'false');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await scanGitHubRepository(request('http://localhost/api/repositories/github', {
      repositoryUrl: 'git@github.com:owner/repo.git',
    }));

    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('local repository scan API', () => {
  it('scans within WORKSPACE_ROOT, ignores credentials, and rejects paths outside the root', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'flowforge-scan-test-'));
    try {
      await mkdir(path.join(root, 'src'), { recursive: true });
      await mkdir(path.join(root, 'secrets'), { recursive: true });
      await writeFile(path.join(root, 'README.md'), '# Safe sample project\n');
      await writeFile(path.join(root, '.env'), 'TEST_SECRET=fixture-only-value\n');
      await writeFile(path.join(root, 'secrets', 'private.key'), 'fixture-only-private-key\n');
      await writeFile(path.join(root, 'src', 'App.java'), 'class App {}\n');
      vi.stubEnv('ENABLE_LOCAL_REPOSITORY_SCAN', 'true');
      vi.stubEnv('WORKSPACE_ROOT', root);

      const allowed = await scanLocalRepository(request('http://localhost/api/repositories/scan', { path: root }));
      const scan = await allowed.json();
      expect(allowed.status).toBe(200);
      expect(scan.summary).toContain('README.md');
      expect(scan.summary).toContain('src/App.java');
      expect(scan.summary).not.toContain('TEST_SECRET');
      expect(scan.summary).not.toContain('fixture-only-value');
      expect(scan.summary).not.toContain('private.key');

      const denied = await scanLocalRepository(request('http://localhost/api/repositories/scan', { path: os.tmpdir() }));
      expect(denied.status).toBe(403);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('returns a helpful error when scanning is not enabled', async () => {
    vi.stubEnv('ENABLE_LOCAL_REPOSITORY_SCAN', 'false');
    const response = await scanLocalRepository(request('http://localhost/api/repositories/scan', { path: process.cwd() }));
    expect(response.status).toBe(403);
  });
});
