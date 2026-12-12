import { NextRequest, NextResponse } from 'next/server';
import { previewChanges, WorkspaceError } from '../../../../lib/coding/workspace';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { repositoryPath?: string; changes?: unknown };
    const files = await previewChanges(typeof body.repositoryPath === 'string' ? body.repositoryPath : '', body.changes);
    return NextResponse.json({ files, canApply: process.env.ENABLE_CODE_WRITES === 'true' });
  } catch (error) {
    const status = error instanceof WorkspaceError ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : '无法生成代码差异预览。' }, { status });
  }
}
