// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as streamCoding } from '../app/api/coding/stream/route';
import { POST as previewCoding } from '../app/api/coding/preview/route';
import { POST as applyCoding } from '../app/api/coding/apply/route';

function request(url: string, body: unknown) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('streaming code generation API', () => {
  it('streams status and code deltas with bounded, redacted local source context', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'flowforge-stream-context-'));
    try {
      await mkdirSafe(path.join(root, 'src'));
      await writeFile(path.join(root, 'src', 'MainActivity.kt'), 'class MainActivity { fun openWorkspace() = true; val apiToken = "local-secret-token" }');
      await writeFile(path.join(root, '.env'), 'DEEPSEEK_API_KEY=must-not-be-read');
      vi.stubEnv('WORKSPACE_ROOT', root);
      vi.stubEnv('ENABLE_LOCAL_REPOSITORY_SCAN', 'true');
      vi.stubEnv('DEEPSEEK_API_KEY', 'server-only-test-key');
      vi.stubEnv('DEEPSEEK_BASE_URL', 'https://api.deepseek.example/v1');
      const upstreamEvents = [
        { choices: [{ delta: { content: '{"changes":[' } }] },
        { choices: [{ delta: { content: '{"path":"src/MainActivity.kt","content":"class MainActivity"}]}' } }] },
      ].map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n';
      const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(upstreamEvents, { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      const response = await streamCoding(request('http://localhost/api/coding/stream', {
        task: 'Update src/MainActivity.kt to add a blank workflow destination.',
        repositoryPath: root,
        repositorySummary: 'Android project summary.',
        workflowContext: 'Confirmed design: keep navigation consistent.',
      }));
      const body = await response.text();

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      expect(body).toContain('已从本地工作区读取 1 个源码文件');
      expect(body).toContain('src/MainActivity.kt');
      expect(body).toContain('"type":"done"');
      expect(body).not.toContain('server-only-test-key');
      expect(fetchMock).toHaveBeenCalledOnce();
      const upstreamBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { messages: Array<{ content: string }> };
      const prompt = upstreamBody.messages[1].content;
      expect(prompt).toContain('fun openWorkspace()');
      expect(prompt).toContain('[REDACTED]');
      expect(prompt).not.toContain('local-secret-token');
      expect(prompt).not.toContain('must-not-be-read');
      expect(prompt).toContain('Confirmed design: keep navigation consistent.');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('does not call the model if the server key is missing', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await streamCoding(request('http://localhost/api/coding/stream', {
      task: 'Add a blank workflow page.', repositoryPath: '.', repositorySummary: 'Project context',
    }));
    expect(response.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('local code preview and approval-gated write API', () => {
  it('previews, applies only after opt-in, and rejects a stale preview', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'flowforge-code-test-'));
    try {
      await mkdirSafe(path.join(root, 'src'));
      await writeFile(path.join(root, 'src', 'App.kt'), 'class App {\n  fun old() = true\n}\n');
      vi.stubEnv('WORKSPACE_ROOT', root);
      vi.stubEnv('ENABLE_CODE_WRITES', 'false');
      const changes = [{ path: 'src/App.kt', content: 'class App {\n  fun workflow() = true\n}\n', reason: 'Add workflow entry point' }];

      const previewResponse = await previewCoding(request('http://localhost/api/coding/preview', { repositoryPath: root, changes }));
      const preview = await previewResponse.json();
      expect(previewResponse.status).toBe(200);
      expect(preview.canApply).toBe(false);
      expect(preview.files[0].diff).toContain('-  fun old()');
      expect(preview.files[0].diff).toContain('+  fun workflow()');

      const disabledWrite = await applyCoding(request('http://localhost/api/coding/apply', {
        repositoryPath: root, changes, originalHashes: { 'src/App.kt': preview.files[0].originalHash },
      }));
      expect(disabledWrite.status).toBe(403);
      expect(await readFile(path.join(root, 'src', 'App.kt'), 'utf8')).toContain('fun old()');

      await writeFile(path.join(root, 'src', 'App.kt'), 'class App {\n  fun concurrentlyChanged() = true\n}\n');
      vi.stubEnv('ENABLE_CODE_WRITES', 'true');
      const staleWrite = await applyCoding(request('http://localhost/api/coding/apply', {
        repositoryPath: root, changes, originalHashes: { 'src/App.kt': preview.files[0].originalHash },
      }));
      expect(staleWrite.status).toBe(409);
      expect(await readFile(path.join(root, 'src', 'App.kt'), 'utf8')).toContain('concurrentlyChanged');

      const freshPreviewResponse = await previewCoding(request('http://localhost/api/coding/preview', { repositoryPath: root, changes }));
      const freshPreview = await freshPreviewResponse.json();
      const applyResponse = await applyCoding(request('http://localhost/api/coding/apply', {
        repositoryPath: root,
        changes,
        originalHashes: Object.fromEntries(freshPreview.files.map((file: { path: string; originalHash: string }) => [file.path, file.originalHash])),
      }));
      expect(applyResponse.status).toBe(200);
      expect((await applyResponse.json()).applied).toEqual(['src/App.kt']);
      expect(await readFile(path.join(root, 'src', 'App.kt'), 'utf8')).toContain('fun workflow()');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects traversal and secret-like targets during preview', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'flowforge-code-path-test-'));
    try {
      vi.stubEnv('WORKSPACE_ROOT', root);
      const traversal = await previewCoding(request('http://localhost/api/coding/preview', {
        repositoryPath: root, changes: [{ path: '../escape.txt', content: 'nope' }],
      }));
      expect(traversal.status).toBe(403);
      const secret = await previewCoding(request('http://localhost/api/coding/preview', {
        repositoryPath: root, changes: [{ path: '.env', content: 'API_KEY=x' }],
      }));
      expect(secret.status).toBe(403);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

async function mkdirSafe(directory: string) {
  const { mkdir } = await import('node:fs/promises');
  await mkdir(directory, { recursive: true });
}
