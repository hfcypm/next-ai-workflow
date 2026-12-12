import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

const MAX_TREE_ITEMS = 300;
const MAX_FILE_SIZE = 10_000;
const MAX_CONTEXT_SIZE = 16_000;
const MAX_SUMMARY_SIZE = 25_000;
const IGNORED_DIRECTORIES = new Set(['.git', '.next', 'node_modules', 'vendor', 'build', 'dist', 'target', 'out', 'coverage', '.gradle']);
const SENSITIVE_PATH = /(^|\/)(?:\.env(?:\..*)?|[^/]*\.(?:pem|key|p12|pfx|keystore|jks|secret)|secrets?|keystores?|certificates?)(?:\/|$)/i;

function parseGitHubRepository(value: string) {
  const input = value.trim();
  const ssh = /^git@github\.com:([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i.exec(input);
  if (ssh) return { owner: ssh[1], repository: ssh[2] };

  try {
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'github.com' || url.username || url.password || url.search || url.hash) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length !== 2) return null;
    const repository = parts[1].replace(/\.git$/i, '');
    if (!/^[A-Za-z0-9_.-]+$/.test(parts[0]) || !/^[A-Za-z0-9_.-]+$/.test(repository)) return null;
    return { owner: parts[0], repository };
  } catch {
    return null;
  }
}

function isIgnoredPath(filePath: string) {
  const parts = filePath.split('/');
  return SENSITIVE_PATH.test(filePath) || parts.some((part) => IGNORED_DIRECTORIES.has(part) || (part.startsWith('.') && part !== '.github'));
}

function redactCredentials(content: string) {
  return content
    .replace(/(["']?\b[A-Za-z0-9_]*(?:password|passwd|secret|token|api[_-]?key|private[_-]?key|client[_-]?secret|credential|storePassword|keyPassword)[A-Za-z0-9_]*["']?\s*(?:=|:)\s*)("[^"]*"|'[^']*'|[^,\s)]+)/gi, '$1"[REDACTED]"')
    .replace(/(\b(?:storeFile|keyStoreFile)\b\s*=\s*(?:file\()?)("[^"]*"|'[^']*')/gi, '$1"[SENSITIVE_PATH]"');
}

function filePriority(filePath: string) {
  const path = filePath.toLowerCase();
  if (path === 'readme.md') return 0;
  if (path === 'settings.gradle.kts' || path === 'settings.gradle') return 1;
  if (path === 'gradle/libs.versions.toml') return 2;
  if (path === 'build.gradle.kts' || path === 'build.gradle') return 3;
  if (/^app\/build\.gradle(?:\.kts)?$/.test(path)) return 4;
  if (/androidmanifest\.xml$/.test(path)) return 5;
  if (/(^|\/)(mainactivity|application)\.(kt|java)$/.test(path)) return 6;
  if (/^docs\/readme\.md$/.test(path)) return 7;
  if (/\/src\/(test|androidtest)\/.*test\.(kt|java)$/.test(path)) return 8;
  if (/\.gradle(?:\.kts)?$/.test(path)) return 9;
  return 99;
}

export async function POST(request: NextRequest) {
  if (process.env.ENABLE_GITHUB_REPOSITORY_SCAN !== 'true') {
    return NextResponse.json({ error: 'GitHub 仓库扫描未启用。请在服务端配置 ENABLE_GITHUB_REPOSITORY_SCAN=true 后重启。' }, { status: 403 });
  }
  try {
    const body = await request.json() as { repositoryUrl?: string };
    const rawUrl = typeof body.repositoryUrl === 'string' ? body.repositoryUrl.slice(0, 500) : '';
    const parsed = parseGitHubRepository(rawUrl);
    if (!parsed) {
      return NextResponse.json({ error: '请输入有效的 GitHub HTTPS 或 SSH 仓库地址。当前仅支持 github.com。' }, { status: 400 });
    }

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Flowforge-Repository-Inspector',
    };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const api = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repository)}`;
    const repositoryResponse = await fetch(api, { headers, signal: AbortSignal.timeout(15_000) });
    if (repositoryResponse.status === 404) {
      return NextResponse.json({ error: '仓库不存在，或它是私有仓库且服务端未配置 GitHub Token。' }, { status: 404 });
    }
    if (repositoryResponse.status === 403) {
      return NextResponse.json({ error: 'GitHub API 暂时限制了请求，请稍后重试；私有仓库请检查服务端 Token 权限。' }, { status: 429 });
    }
    if (!repositoryResponse.ok) return NextResponse.json({ error: '无法读取 GitHub 仓库信息。' }, { status: 502 });

    const repository = await repositoryResponse.json() as { full_name?: string; private?: boolean; default_branch?: string; html_url?: string; permissions?: { push?: boolean } };
    const branch = repository.default_branch || 'main';
    const treeUrl = `${api}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
    const treeResponse = await fetch(treeUrl, { headers, signal: AbortSignal.timeout(20_000) });
    if (!treeResponse.ok) return NextResponse.json({ error: '已连接仓库，但无法读取默认分支文件目录。' }, { status: 502 });
    const treeData = await treeResponse.json() as { truncated?: boolean; tree?: Array<{ path: string; type: string; size?: number; mode?: string }> };
    const allItems = treeData.tree || [];
    const sensitiveFileCount = allItems.filter((item) => item.type === 'blob' && SENSITIVE_PATH.test(item.path) && item.path.split('/').pop()?.toLowerCase() !== '.env.example').length;
    const visibleItems = allItems.filter((item) => item.mode !== '120000' && !isIgnoredPath(item.path));
    const fileTree = visibleItems.slice(0, MAX_TREE_ITEMS).map((item) => item.type === 'tree' ? `${item.path}/` : item.path);
    const truncated = Boolean(treeData.truncated) || visibleItems.length > MAX_TREE_ITEMS;

    const candidates = visibleItems
      .filter((item) => item.type === 'blob' && item.size !== undefined && item.size <= MAX_FILE_SIZE && filePriority(item.path) < 99)
      .sort((a, b) => filePriority(a.path) - filePriority(b.path) || a.path.localeCompare(b.path))
      .slice(0, 10);

    const sections: string[] = [];
    let contextSize = 0;
    for (const file of candidates) {
      if (contextSize >= MAX_CONTEXT_SIZE) break;
      const encodedPath = file.path.split('/').map(encodeURIComponent).join('/');
      const response = await fetch(`${api}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`, {
        headers, signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) continue;
      const data = await response.json() as { content?: string; encoding?: string; size?: number };
      if (data.encoding !== 'base64' || !data.content || (data.size || 0) > MAX_FILE_SIZE) continue;
      const rawContent = Buffer.from(data.content.replace(/\s/g, ''), 'base64').toString('utf8');
      if (rawContent.includes('\u0000')) continue;
      const content = redactCredentials(rawContent);
      const remaining = MAX_CONTEXT_SIZE - contextSize;
      const excerpt = content.slice(0, remaining);
      sections.push(`### ${file.path}\n\n\`\`\`text\n${excerpt}${excerpt.length < content.length ? '\n…（文件内容已截断）' : ''}\n\`\`\``);
      contextSize += Buffer.byteLength(excerpt, 'utf8');
    }

    const treeExcerpt = fileTree.map((item) => `- ${item}`).join('\n') || '- 未找到可展示文件';
    const boundedTree = `${treeExcerpt.slice(0, 6_000)}${treeExcerpt.length > 6_000 ? '\n…（目录结构已截断）' : ''}`;
    const summary = `仓库：${repository.full_name || `${parsed.owner}/${parsed.repository}`}\n默认分支：${branch}\n公开状态：${repository.private ? '私有仓库' : '公开仓库'}\n文件数：${visibleItems.filter((item) => item.type === 'blob').length}${truncated ? '（目录树已截断）' : ''}\n\n## 目录结构（节选）\n${boundedTree}\n\n## 项目关键文件（节选）\n${sections.join('\n\n') || '未找到可安全读取的项目说明或源代码文件。'}`.slice(0, MAX_SUMMARY_SIZE);

    return NextResponse.json({
      repositoryUrl: repository.html_url || `https://github.com/${parsed.owner}/${parsed.repository}`,
      fullName: repository.full_name || `${parsed.owner}/${parsed.repository}`,
      defaultBranch: branch,
      isPrivate: Boolean(repository.private),
      fileCount: visibleItems.filter((item) => item.type === 'blob').length,
      sensitiveFileCount,
      truncated,
      summary,
      canPush: Boolean(process.env.GITHUB_TOKEN && repository.permissions?.push),
      remoteWritesEnabled: process.env.ENABLE_GITHUB_REPOSITORY_WRITES === 'true',
    });
  } catch (error) {
    console.error('GitHub repository inspection failed:', error);
    const name = (error as NodeJS.ErrnoException)?.name;
    const message = name === 'TimeoutError' ? '读取 GitHub 仓库超时，请稍后重试。' : '连接 GitHub 失败，请检查网络或稍后重试。';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
