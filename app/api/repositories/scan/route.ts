import { NextRequest, NextResponse } from 'next/server';
import { readdir, realpath, stat, readFile } from 'node:fs/promises';
import path from 'node:path';

export const runtime = 'nodejs';

const IGNORED_DIRECTORIES = new Set([
  '.git', '.next', 'node_modules', '.idea', '.vscode', 'vendor', 'build', 'dist', 'target', 'out', 'coverage', '.gradle', 'secrets', 'secret', 'keystore', 'keystores', 'certificates',
]);
const SENSITIVE_FILE = /^(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx|keystore|jks|secret))$/i;
const KEY_FILES = /(^|\/)(README(?:\.[^/]*)?|package\.json|tsconfig\.json|pom\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|gradle\.properties|AndroidManifest\.xml|requirements\.txt|pyproject\.toml|go\.mod|Cargo\.toml|pubspec\.yaml|composer\.json|\.csproj|\.sln)$/i;
const MAX_FILES = 220;
const MAX_DEPTH = 5;
const MAX_FILE_BYTES = 12_000;
const MAX_CONTEXT_BYTES = 16_000;

function isWithin(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

export async function POST(request: NextRequest) {
  if (process.env.ENABLE_LOCAL_REPOSITORY_SCAN !== 'true') {
    return NextResponse.json({ error: '本地仓库扫描未启用。请在服务端配置 ENABLE_LOCAL_REPOSITORY_SCAN=true 后重启。' }, { status: 403 });
  }
  try {
    const body = await request.json() as { path?: string };
    const requestedPath = typeof body.path === 'string' ? body.path.trim() : '';
    if (!requestedPath || requestedPath.length > 1000) {
      return NextResponse.json({ error: '请输入有效的本地项目路径。' }, { status: 400 });
    }

    const configuredRoot = path.resolve(/*turbopackIgnore: true*/ process.env.WORKSPACE_ROOT || process.cwd());
    const allowedRoot = await realpath(/*turbopackIgnore: true*/ configuredRoot);
    const candidate = path.isAbsolute(requestedPath) ? path.resolve(/*turbopackIgnore: true*/ requestedPath) : path.resolve(allowedRoot, requestedPath);
    const projectPath = await realpath(/*turbopackIgnore: true*/ candidate);
    if (!isWithin(allowedRoot, projectPath)) {
      return NextResponse.json({ error: '为保护服务器文件，路径必须位于 WORKSPACE_ROOT 允许目录内。' }, { status: 403 });
    }
    if (!(await stat(projectPath)).isDirectory()) {
      return NextResponse.json({ error: '指定路径不是一个目录。' }, { status: 400 });
    }

    const files: string[] = [];
    let truncated = false;
    const walk: (directory: string, depth: number) => Promise<void> = async (directory, depth) => {
      if (depth > MAX_DEPTH || files.length >= MAX_FILES) {
        truncated = true;
        return;
      }
      let entries;
      try {
        entries = await readdir(directory, { withFileTypes: true });
      } catch {
        return;
      }
      entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (files.length >= MAX_FILES) { truncated = true; break; }
        if (entry.isSymbolicLink() || SENSITIVE_FILE.test(entry.name)) continue;
        const absolute = path.join(directory, entry.name);
        const relative = path.relative(projectPath, absolute).split(path.sep).join('/');
        if (entry.isDirectory()) {
          if (IGNORED_DIRECTORIES.has(entry.name) || entry.name.startsWith('.')) continue;
          files.push(`${relative}/`);
          await walk(absolute, depth + 1);
        } else if (entry.isFile()) {
          files.push(relative);
        }
      }
    };
    await walk(projectPath, 0);

    const selectedFiles: string[] = [];
    let contextBytes = 0;
    for (const relative of files) {
      if (relative.endsWith('/') || !KEY_FILES.test(relative) || SENSITIVE_FILE.test(path.basename(relative))) continue;
      const absolute = path.join(projectPath, relative);
      try {
        const resolved = await realpath(absolute);
        if (!isWithin(projectPath, resolved)) continue;
        const metadata = await stat(resolved);
        if (!metadata.isFile() || metadata.size > MAX_FILE_BYTES || contextBytes + metadata.size > MAX_CONTEXT_BYTES) continue;
        const content = await readFile(resolved, 'utf8');
        if (content.includes('\u0000')) continue;
        selectedFiles.push(`### ${relative}\n\n\`\`\`text\n${content}\n\`\`\``);
        contextBytes += metadata.size;
      } catch {
        // Skip unreadable or concurrently changed files.
      }
    }

    const tree = files.map((file) => `- ${file}`).join('\n') || '- (目录为空或没有可展示文件)';
    const keyContents = selectedFiles.length ? selectedFiles.join('\n\n') : '未发现可读取的项目说明或构建配置文件。';
    const summary = `项目目录：${path.basename(projectPath)}（服务器允许目录内）\n扫描文件/目录：${files.length}${truncated ? '（已达到扫描上限，结果不完整）' : ''}\n\n## 项目目录结构\n${tree}\n\n## 项目说明与构建配置\n${keyContents}`.slice(0, 25_000);

    return NextResponse.json({
      fileCount: files.filter((item) => !item.endsWith('/')).length,
      truncated,
      summary,
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    const message = code === 'ENOENT' ? '找不到该路径，请确认服务器上的目录存在。' : '扫描失败，请检查路径和目录权限。';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
