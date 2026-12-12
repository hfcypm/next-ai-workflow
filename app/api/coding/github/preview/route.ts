import { NextRequest, NextResponse } from 'next/server';
import { GitHubWriteError, previewRemoteChanges } from '../../../../../lib/github/write';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { repositoryUrl?: unknown; changes?: unknown };
    const repositoryUrl = typeof body.repositoryUrl === 'string' ? body.repositoryUrl.slice(0, 500) : '';
    const result = await previewRemoteChanges(repositoryUrl, body.changes);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof GitHubWriteError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('GitHub change preview failed:', error);
    return NextResponse.json({ error: '无法读取 GitHub 文件并创建差异预览。' }, { status: 502 });
  }
}
