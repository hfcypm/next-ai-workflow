import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CodeWorkbench from '../app/components/code-workbench';

const jsonResponse = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AI coding handoff', () => {
  it('auto-starts from the approved plan and workflow context, then stops at a review-only diff', async () => {
    const modelOutput = JSON.stringify({ changes: [{ path: 'src/feature.ts', content: 'export const ready = true;\n', reason: 'Add feature' }] });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/coding/stream') {
        const event = `data: ${JSON.stringify({ type: 'delta', content: modelOutput })}\n\ndata: ${JSON.stringify({ type: 'done' })}\n\n`;
        return new Response(event, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      if (url === '/api/coding/github/preview') {
        return jsonResponse({
          canApply: false,
          baseCommitSha: 'a'.repeat(40),
          files: [{ path: 'src/feature.ts', reason: 'Add feature', isNew: true, diff: '+++ b/src/feature.ts\n+export const ready = true;\n' }],
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const onAutoStartConsumed = vi.fn();

    render(<CodeWorkbench
      repositoryPath=""
      repositoryUrl="https://github.com/acme/demo"
      repositorySummary="Repository summary"
      workflowContext="Confirmed requirements: add the feature safely."
      initialTask={'# Confirmed implementation plan\n\n1. Add the feature.'}
      autoStartToken="handoff-1"
      onAutoStartConsumed={onAutoStartConsumed}
      onRepositoryPathChange={() => undefined}
    />);

    expect(await screen.findByText('src/feature.ts')).toBeInTheDocument();
    expect(screen.getByLabelText('本次编码需求')).toHaveValue('# Confirmed implementation plan\n\n1. Add the feature.');
    expect(screen.getByText('GitHub 只读预览')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认并推送到新分支' })).toBeDisabled();
    expect(onAutoStartConsumed).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const streamCall = fetchMock.mock.calls.find(([url]) => String(url) === '/api/coding/stream');
    const streamBody = JSON.parse(String(streamCall?.[1]?.body));
    expect(streamBody.task).toContain('Confirmed implementation plan');
    expect(streamBody.workflowContext).toContain('Confirmed requirements');
    expect(streamBody.repositoryUrl).toBe('https://github.com/acme/demo');
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/apply'))).toBe(false);
  });
});
