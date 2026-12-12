import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';

export type ProposedFile = { path: string; content: string; reason?: string };
export type FilePreview = { path: string; reason: string; isNew: boolean; originalHash: string; diff: string };

const MAX_FILES = 10;
const MAX_FILE_BYTES = 200_000;
const MAX_TOTAL_BYTES = 500_000;
const BLOCKED_PARTS = new Set(['.git', 'node_modules', '.next', 'dist', 'build', 'target', 'vendor', 'secrets', 'secret', 'keystore', 'keystores', 'certificates']);
const SENSITIVE_FILE = /^(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx|keystore|jks|secret))$/i;

export class WorkspaceError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function within(root: string, target: string) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function sha256(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function validateRelativeFile(filePath: string) {
  if (!filePath || filePath.length > 500 || filePath.includes('\0') || filePath.includes('\\') || path.posix.isAbsolute(filePath) || /^[A-Za-z]:/.test(filePath)) {
    throw new WorkspaceError('文件路径必须是项目目录内的相对路径。');
  }
  const parts = filePath.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || BLOCKED_PARTS.has(part.toLowerCase()) || SENSITIVE_FILE.test(part))) {
    throw new WorkspaceError('路径包含被禁止访问的目录或敏感文件。', 403);
  }
  return parts;
}

export async function resolveWorkspace(repositoryPath: string) {
  if (!repositoryPath || repositoryPath.length > 1000) throw new WorkspaceError('请填写服务器可访问的本地工作区路径。');
  const allowedRoot = await realpath(path.resolve(process.env.WORKSPACE_ROOT || process.cwd()));
  const candidate = path.isAbsolute(repositoryPath) ? path.resolve(repositoryPath) : path.resolve(allowedRoot, repositoryPath);
  const projectRoot = await realpath(candidate);
  if (!within(allowedRoot, projectRoot)) throw new WorkspaceError('工作区必须位于 WORKSPACE_ROOT 允许目录内。', 403);
  if (!(await stat(projectRoot)).isDirectory()) throw new WorkspaceError('指定工作区不是目录。');
  return projectRoot;
}

async function readCurrentFile(projectRoot: string, filePath: string) {
  const parts = validateRelativeFile(filePath);
  const target = path.resolve(projectRoot, ...parts);
  if (!within(projectRoot, target) || target === projectRoot) throw new WorkspaceError('文件路径越界。', 403);

  const parentPath = path.dirname(target);
  let parentRealPath: string;
  try {
    parentRealPath = await realpath(parentPath);
  } catch {
    throw new WorkspaceError(`目标目录不存在：${path.posix.dirname(filePath)}`);
  }
  if (!within(projectRoot, parentRealPath)) throw new WorkspaceError('目标目录通过符号链接越界。', 403);

  try {
    const metadata = await lstat(target);
    if (metadata.isSymbolicLink() || !metadata.isFile()) throw new WorkspaceError('只允许读取普通文本文件，不允许符号链接。', 403);
    const resolved = await realpath(target);
    if (!within(projectRoot, resolved)) throw new WorkspaceError('文件通过符号链接越界。', 403);
    if (metadata.size > MAX_FILE_BYTES) throw new WorkspaceError(`文件超过 ${MAX_FILE_BYTES} 字节限制：${filePath}`);
    const content = await readFile(resolved, 'utf8');
    if (content.includes('\0')) throw new WorkspaceError(`不支持二进制文件：${filePath}`);
    return { content, isNew: false };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { content: '', isNew: true };
    throw error;
  }
}

function validateChanges(changes: unknown): ProposedFile[] {
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > MAX_FILES) {
    throw new WorkspaceError(`一次只能预览 1 到 ${MAX_FILES} 个文件。`);
  }
  const seen = new Set<string>();
  let totalBytes = 0;
  const result = changes.map((item) => {
    if (!item || typeof item !== 'object') throw new WorkspaceError('文件修改格式不正确。');
    const change = item as Partial<ProposedFile>;
    if (typeof change.path !== 'string' || typeof change.content !== 'string') throw new WorkspaceError('每个修改必须包含 path 和 content。');
    const parts = validateRelativeFile(change.path);
    const cleanPath = parts.join('/');
    if (seen.has(cleanPath)) throw new WorkspaceError(`重复的文件路径：${cleanPath}`);
    seen.add(cleanPath);
    const bytes = Buffer.byteLength(change.content, 'utf8');
    if (bytes > MAX_FILE_BYTES) throw new WorkspaceError(`单文件修改超过 ${MAX_FILE_BYTES} 字节：${cleanPath}`);
    totalBytes += bytes;
    return { path: cleanPath, content: change.content, reason: typeof change.reason === 'string' ? change.reason.slice(0, 500) : '' };
  });
  if (totalBytes > MAX_TOTAL_BYTES) throw new WorkspaceError(`所有修改总量不能超过 ${MAX_TOTAL_BYTES} 字节。`);
  return result;
}

export async function previewChanges(repositoryPath: string, untrustedChanges: unknown): Promise<FilePreview[]> {
  const projectRoot = await resolveWorkspace(repositoryPath);
  const changes = validateChanges(untrustedChanges);
  const previews: FilePreview[] = [];
  for (const change of changes) {
    const current = await readCurrentFile(projectRoot, change.path);
    previews.push({
      path: change.path,
      reason: change.reason || 'AI 建议修改',
      isNew: current.isNew,
      originalHash: sha256(current.content),
      diff: createTwoFilesPatch(`a/${change.path}`, `b/${change.path}`, current.content, change.content, '当前文件', '建议修改', { context: 3 }),
    });
  }
  return previews;
}

export async function applyChanges(repositoryPath: string, untrustedChanges: unknown, originalHashes: unknown) {
  if (process.env.ENABLE_CODE_WRITES !== 'true') throw new WorkspaceError('代码写入未启用；请在服务端设置 ENABLE_CODE_WRITES=true。', 403);
  const projectRoot = await resolveWorkspace(repositoryPath);
  const changes = validateChanges(untrustedChanges);
  if (!originalHashes || typeof originalHashes !== 'object') throw new WorkspaceError('缺少预览时的原文件校验值。');
  const hashes = originalHashes as Record<string, unknown>;
  const targets: Array<{ path: string; absolute: string; before: string; after: string; mode: number; isNew: boolean }> = [];

  for (const change of changes) {
    const current = await readCurrentFile(projectRoot, change.path);
    if (typeof hashes[change.path] !== 'string' || hashes[change.path] !== sha256(current.content)) {
      throw new WorkspaceError(`文件在预览后发生变化，请重新生成预览：${change.path}`, 409);
    }
    const absolute = path.resolve(projectRoot, ...change.path.split('/'));
    const metadata = current.isNew ? null : await stat(absolute);
    targets.push({ path: change.path, absolute, before: current.content, after: change.content, mode: metadata?.mode ?? 0o644, isNew: current.isNew });
  }

  const staged: Array<{ target: typeof targets[number]; temporary: string }> = [];
  const written: typeof targets = [];
  try {
    for (const target of targets) {
      const temporary = `${target.absolute}.flowforge-${randomUUID()}.tmp`;
      await writeFile(temporary, target.after, { encoding: 'utf8', flag: 'wx', mode: target.mode });
      staged.push({ target, temporary });
    }
    for (const entry of staged) {
      await rename(entry.temporary, entry.target.absolute);
      written.push(entry.target);
    }
    return { applied: written.map((item) => item.path) };
  } catch (error) {
    for (const item of written.reverse()) {
      try {
        if (item.isNew) await rm(item.absolute, { force: true });
        else await writeFile(item.absolute, item.before, { encoding: 'utf8', mode: item.mode });
      } catch { /* The original error is more actionable; the response will report partial rollback if needed. */ }
    }
    for (const entry of staged) await rm(entry.temporary, { force: true }).catch(() => undefined);
    console.error('Workspace write failed; rollback attempted:', error);
    throw new WorkspaceError('写入失败，已尝试回滚本次修改；请检查工作区文件权限。', 500);
  }
}
