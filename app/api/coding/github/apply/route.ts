import { NextRequest, NextResponse } from 'next/server';
import { GitHubWriteError, pushRemoteChanges } from '../../../../../lib/github/write';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) return NextResponse.json({ error: '跨站请求被拒绝。' }, { status: 403 });
    } catch {
      return NextResponse.json({ error: '请求来源无效。' }, { status: 403 });
    }
  }

  try {
    const body = await request.json() as { repositoryUrl?: unknown; baseCommitSha?: unknown; changes?: unknown };
    const repositoryUrl = typeof body.repositoryUrl === 'string' ? body.repositoryUrl.slice(0, 500) : '';
    const baseCommitSha = typeof body.baseCommitSha === 'string' ? body.baseCommitSha : '';
    const result = await pushRemoteChanges(repositoryUrl, baseCommitSha, body.changes);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof GitHubWriteError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('GitHub branch push failed:', error);
    return NextResponse.json({ error: '推送新分支失败；请检查 GitHub Token 权限和仓库规则。' }, { status: 502 });
  }
}
