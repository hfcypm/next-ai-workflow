import { NextRequest, NextResponse } from 'next/server';
import { applyChanges, WorkspaceError } from '../../../../lib/coding/workspace';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { repositoryPath?: string; changes?: unknown; originalHashes?: unknown };
    const result = await applyChanges(
      typeof body.repositoryPath === 'string' ? body.repositoryPath : '',
      body.changes,
      body.originalHashes,
    );
    return NextResponse.json(result);
  } catch (error) {
    const status = error instanceof WorkspaceError ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : '应用代码修改失败。' }, { status });
  }
}
