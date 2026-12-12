import { randomUUID } from 'node:crypto';
import { createTwoFilesPatch } from 'diff';

const API = 'https://api.github.com';
const MAX_FILES = 10;
const MAX_FILE_BYTES = 200_000;
const MAX_TOTAL_BYTES = 500_000;
const BLOCKED_PARTS = new Set(['.git', '.github', 'node_modules', '.next', 'dist', 'build', 'target', 'vendor', 'secrets', 'secret', 'keystore', 'keystores', 'certificates']);
const SENSITIVE_FILE = /^(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx|keystore|jks|secret))$/i;

type GitHubRepository = {
  full_name: string;
  html_url: string;
  default_branch: string;
  permissions?: { push?: boolean };
};
type TreeItem = { path: string; mode: string; type: string; sha: string; size?: number };
type GitHubState = {
  owner: string;
  repo: string;
  api: string;
  repository: GitHubRepository;
  branch: string;
  headSha: string;
  treeSha: string;
  tree: TreeItem[];
};
export type RemoteChange = { path: string; content: string; reason?: string };
export type RemoteFilePreview = { path: string; reason: string; isNew: boolean; diff: string };

export class GitHubWriteError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function parseGitHubRepository(value: string) {
  const input = value.trim();
  const ssh = /^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(input);
  if (ssh) return { owner: ssh[1], repo: ssh[2] };
  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'github.com' || url.username || url.password || url.search || url.hash) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length !== 2) return null;
    const repo = parts[1].replace(/\.git$/i, '');
    if (!/^[A-Za-z0-9_.-]+$/.test(parts[0]) || !/^[A-Za-z0-9_.-]+$/.test(repo)) return null;
    return { owner: parts[0], repo };
  } catch {
    return null;
  }
}

function headers() {
  const result: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Flowforge-Repository-Writer',
  };
  if (process.env.GITHUB_TOKEN) result.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return result;
}

async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers: { ...headers(), ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(15_000) });
  } catch (error) {
    const name = (error as NodeJS.ErrnoException)?.name;
    throw new GitHubWriteError(name === 'TimeoutError' ? 'GitHub API 请求超时，请稍后重试。' : '无法连接 GitHub API。', 502);
  }
  if (!response.ok) {
    const status = response.status === 404 ? 404 : response.status === 409 ? 409 : response.status === 422 ? 409 : response.status === 403 ? 403 : 502;
    if (response.status === 404) throw new GitHubWriteError('仓库或默认分支不可访问；私有仓库需要配置有权限的服务端 GITHUB_TOKEN。', status);
    if (response.status === 403) throw new GitHubWriteError('GitHub 拒绝请求。请确认 Token 有 Contents 读写权限和仓库写入权限，并检查 API 限流。', status);
    if (response.status === 409 || response.status === 422) throw new GitHubWriteError('GitHub 分支状态已变化或文件变更冲突，请重新生成预览。', status);
    throw new GitHubWriteError(`GitHub API 请求失败（HTTP ${response.status}）。`, status);
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

function validateChanges(value: unknown): RemoteChange[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_FILES) {
    throw new GitHubWriteError(`一次只能预览 1 到 ${MAX_FILES} 个文件。`);
  }
  const seen = new Set<string>();
  let totalBytes = 0;
  const normalized = value.map((item) => {
    if (!item || typeof item !== 'object') throw new GitHubWriteError('文件修改格式不正确。');
    const change = item as Partial<RemoteChange>;
    if (typeof change.path !== 'string' || typeof change.content !== 'string') throw new GitHubWriteError('每个修改必须包含 path 和完整 content。');
    const filePath = change.path;
    if (!filePath || filePath.length > 500 || filePath.includes('\0') || filePath.includes('\\') || filePath.startsWith('/') || /^[A-Za-z]:/.test(filePath)) {
      throw new GitHubWriteError('文件路径必须是项目内的相对路径。');
    }
    const parts = filePath.split('/');
    if (parts.some((part) => !part || part === '.' || part === '..' || BLOCKED_PARTS.has(part.toLowerCase()) || SENSITIVE_FILE.test(part))) {
      throw new GitHubWriteError('修改包含被禁止访问的目录或敏感文件。', 403);
    }
    if (seen.has(filePath)) throw new GitHubWriteError(`重复的文件路径：${filePath}`);
    seen.add(filePath);
    if (change.content.includes('\0')) throw new GitHubWriteError(`不支持二进制文件：${filePath}`);
    const bytes = Buffer.byteLength(change.content, 'utf8');
    if (bytes > MAX_FILE_BYTES) throw new GitHubWriteError(`单文件修改超过 ${MAX_FILE_BYTES} 字节：${filePath}`);
    totalBytes += bytes;
    return { path: filePath, content: change.content, reason: typeof change.reason === 'string' ? change.reason.slice(0, 500) : '' };
  });
  if (totalBytes > MAX_TOTAL_BYTES) throw new GitHubWriteError(`所有修改总量不能超过 ${MAX_TOTAL_BYTES} 字节。`);
  return normalized;
}

async function loadState(repositoryUrl: string): Promise<GitHubState> {
  const parsed = parseGitHubRepository(repositoryUrl);
  if (!parsed) throw new GitHubWriteError('请输入有效的 GitHub HTTPS 或 SSH 仓库地址。当前仅支持 github.com。');
  const api = `${API}/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;
  const repository = await apiRequest<GitHubRepository>(api);
  const branch = repository.default_branch || 'main';
  const branchData = await apiRequest<{ commit: { sha: string; commit: { tree: { sha: string } } } }>(`${api}/branches/${encodeURIComponent(branch)}`);
  const headSha = branchData.commit.sha;
  const treeSha = branchData.commit.commit.tree.sha;
  const treeData = await apiRequest<{ truncated?: boolean; tree?: TreeItem[] }>(`${api}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`);
  if (treeData.truncated) throw new GitHubWriteError('仓库目录树过大，无法安全核对文件状态；请先使用本地工作区模式。', 413);
  return { ...parsed, api, repository, branch, headSha, treeSha, tree: treeData.tree || [] };
}

async function readBlob(api: string, sha: string, filePath: string) {
  const blob = await apiRequest<{ encoding?: string; content?: string; size?: number }>(`${api}/git/blobs/${encodeURIComponent(sha)}`);
  if (blob.encoding !== 'base64' || !blob.content || (blob.size || 0) > MAX_FILE_BYTES) {
    throw new GitHubWriteError(`目标文件不是受支持的小型文本文件：${filePath}`);
  }
  const content = Buffer.from(blob.content.replace(/\s/g, ''), 'base64').toString('utf8');
  if (content.includes('\0')) throw new GitHubWriteError(`不支持二进制文件：${filePath}`);
  return content;
}

async function getTargets(state: GitHubState, changes: RemoteChange[]) {
  const items = new Map(state.tree.map((item) => [item.path, item]));
  const targets = [] as Array<{ change: RemoteChange; current: string; isNew: boolean; mode: string }>;
  for (const change of changes) {
    const item = items.get(change.path);
    if (item && (item.type !== 'blob' || item.mode === '120000' || item.mode === '160000')) {
      throw new GitHubWriteError(`拒绝修改符号链接或非普通文件：${change.path}`, 403);
    }
    if (item && (item.size || 0) > MAX_FILE_BYTES) throw new GitHubWriteError(`原文件超过 ${MAX_FILE_BYTES} 字节：${change.path}`);
    const current = item ? await readBlob(state.api, item.sha, change.path) : '';
    targets.push({ change, current, isNew: !item, mode: item?.mode === '100755' ? '100755' : '100644' });
  }
  return targets;
}

export async function previewRemoteChanges(repositoryUrl: string, untrustedChanges: unknown) {
  const changes = validateChanges(untrustedChanges);
  const state = await loadState(repositoryUrl);
  const targets = await getTargets(state, changes);
  const files: RemoteFilePreview[] = targets.map(({ change, current, isNew }) => ({
    path: change.path,
    reason: change.reason || 'AI 建议修改',
    isNew,
    diff: createTwoFilesPatch(`a/${change.path}`, `b/${change.path}`, current, change.content, `默认分支 ${state.branch}`, '建议修改', { context: 3 }),
  }));
  return {
    files,
    fullName: state.repository.full_name,
    repositoryUrl: state.repository.html_url,
    defaultBranch: state.branch,
    baseCommitSha: state.headSha,
    canPush: Boolean(process.env.ENABLE_GITHUB_REPOSITORY_WRITES === 'true' && process.env.GITHUB_TOKEN && state.repository.permissions?.push),
    pushEnabled: process.env.ENABLE_GITHUB_REPOSITORY_WRITES === 'true',
  };
}

export async function pushRemoteChanges(repositoryUrl: string, baseCommitSha: string, untrustedChanges: unknown) {
  if (process.env.ENABLE_GITHUB_REPOSITORY_WRITES !== 'true') {
    throw new GitHubWriteError('远程仓库写入未启用；请在可信服务端设置 ENABLE_GITHUB_REPOSITORY_WRITES=true。', 403);
  }
  if (!process.env.GITHUB_TOKEN) throw new GitHubWriteError('未配置服务端 GITHUB_TOKEN；需要具有 Contents 读写权限的 fine-grained token。', 503);
  if (typeof baseCommitSha !== 'string' || !/^[a-f0-9]{40}$/i.test(baseCommitSha)) throw new GitHubWriteError('缺少有效的预览基线，请重新创建预览。');
  const changes = validateChanges(untrustedChanges);
  const state = await loadState(repositoryUrl);
  if (!state.repository.permissions?.push) throw new GitHubWriteError('当前 GitHub Token 对此仓库没有写入权限。', 403);
  if (state.headSha !== baseCommitSha) throw new GitHubWriteError('仓库默认分支在预览后已变化，请重新生成差异预览。', 409);
  const targets = await getTargets(state, changes);

  const tree = await apiRequest<{ sha: string }>(`${state.api}/git/trees`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      base_tree: state.treeSha,
      tree: targets.map(({ change, mode }) => ({ path: change.path, mode, type: 'blob', content: change.content })),
    }),
  });
  const commit = await apiRequest<{ sha: string; html_url: string }>(`${state.api}/git/commits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'AI-assisted changes via Flowforge', tree: tree.sha, parents: [state.headSha] }),
  });
  const suffix = randomUUID().replace(/-/g, '').slice(0, 10);
  const branchName = `flowforge/ai-${new Date().toISOString().slice(0, 10)}-${suffix}`;
  await apiRequest(`${state.api}/git/refs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref: `refs/heads/${branchName}`, sha: commit.sha }),
  });

  return {
    branch: branchName,
    branchUrl: `${state.repository.html_url}/tree/${branchName}`,
    commitUrl: commit.html_url,
    applied: targets.map(({ change }) => change.path),
    defaultBranch: state.branch,
  };
}
