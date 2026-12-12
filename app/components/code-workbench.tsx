'use client';

import { useEffect, useRef, useState } from 'react';
import { Card } from '../../components/ui/card';

type ProposedFile = { path: string; content: string; reason?: string };
type PreviewFile = { path: string; reason: string; isNew: boolean; originalHash?: string; diff: string };
type EventMessage = { type: 'status' | 'delta' | 'done' | 'error'; message?: string; content?: string };
type RemotePushResult = { branch?: string; branchUrl?: string; commitUrl?: string; applied?: string[] };
type PreviewResult = { error?: string; files?: PreviewFile[]; canApply?: boolean; baseCommitSha?: string };

type Props = {
  repositoryPath: string;
  repositoryUrl: string;
  repositorySummary: string;
  workflowContext?: string;
  initialTask?: string;
  autoStartToken?: string;
  onAutoStartConsumed?: () => void;
  onRepositoryPathChange: (value: string) => void;
};

function parseChanges(output: string): ProposedFile[] {
  const normalized = output.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const parsed = JSON.parse(normalized) as { changes?: unknown };
  if (!Array.isArray(parsed.changes) || parsed.changes.length === 0) throw new Error('模型未返回 changes 文件列表。');
  return parsed.changes.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('模型返回的文件格式不正确。');
    const change = item as Partial<ProposedFile>;
    if (typeof change.path !== 'string' || typeof change.content !== 'string') throw new Error('每个文件必须包含 path 和完整 content。');
    return { path: change.path, content: change.content, reason: typeof change.reason === 'string' ? change.reason : '' };
  });
}

export default function CodeWorkbench({ repositoryPath, repositoryUrl, repositorySummary, workflowContext = '', initialTask = '', autoStartToken = '', onAutoStartConsumed, onRepositoryPathChange }: Props) {
  const [task, setTask] = useState(initialTask);
  const [streaming, setStreaming] = useState(false);
  const [applying, setApplying] = useState(false);
  const [output, setOutput] = useState('');
  const [events, setEvents] = useState<string[]>([]);
  const [changes, setChanges] = useState<ProposedFile[]>([]);
  const [preview, setPreview] = useState<PreviewFile[]>([]);
  const [canApply, setCanApply] = useState(false);
  const [applied, setApplied] = useState<string[]>([]);
  const [remoteBaseCommitSha, setRemoteBaseCommitSha] = useState('');
  const [remotePush, setRemotePush] = useState<RemotePushResult | null>(null);
  const [error, setError] = useState('');
  const remoteTarget = Boolean(repositoryUrl.trim() && !repositoryPath.trim());
  const abortRef = useRef<AbortController | null>(null);
  const autoStartHandled = useRef('');

  async function startCoding(taskOverride = task) {
    const requestTask = taskOverride;
    if (!repositoryPath.trim() && !repositoryUrl.trim()) { setError('请先连接 GitHub 仓库，或填写运行 Next.js 服务的本地项目路径。'); return; }
    if (!repositorySummary.trim()) { setError('先扫描或连接仓库，生成项目理解摘要。'); return; }
    if (!requestTask.trim()) { setError('请描述本次代码修改需求。'); return; }

    const abortController = new AbortController();
    abortRef.current = abortController;
    setStreaming(true);
    setOutput('');
    setEvents([]);
    setChanges([]);
    setPreview([]);
    setApplied([]);
    setRemotePush(null);
    setRemoteBaseCommitSha('');
    setError('');
    let completeOutput = '';
    try {
      const response = await fetch('/api/coding/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: requestTask, repositoryPath: remoteTarget ? '' : repositoryPath, repositoryUrl: remoteTarget ? repositoryUrl : '', repositorySummary, workflowContext }),
        signal: abortController.signal,
      });
      if (!response.ok) throw new Error(((await response.json()) as { error?: string }).error || '代码生成请求失败。');
      if (!response.body) throw new Error('浏览器不支持流式响应。');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamError = '';
      const handleFrame = (frame: string) => {
        for (const line of frame.split(/\r?\n/)) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data) continue;
          const event = JSON.parse(data) as EventMessage;
          if (event.type === 'status' && event.message) setEvents((previous) => [...previous, event.message!]);
          if (event.type === 'delta' && event.content) {
            completeOutput += event.content;
            setOutput(completeOutput);
          }
          if (event.type === 'error') streamError = event.message || '代码生成流中断。';
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let boundary = buffer.indexOf('\n\n');
        while (boundary >= 0) {
          handleFrame(buffer.slice(0, boundary));
          buffer = buffer.slice(boundary + 2);
          boundary = buffer.indexOf('\n\n');
        }
      }
      if (buffer.trim()) handleFrame(buffer);
      if (streamError) throw new Error(streamError);
      if (abortController.signal.aborted) throw new Error('已停止生成；未应用文件修改。');
      setEvents((previous) => [...previous, '正在解析文件列表并计算差异。']);
      const parsedChanges = parseChanges(completeOutput);
      setChanges(parsedChanges);
      const previewResponse = await fetch(remoteTarget ? '/api/coding/github/preview' : '/api/coding/preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(remoteTarget ? { repositoryUrl, changes: parsedChanges } : { repositoryPath, changes: parsedChanges }),
      });
      const previewData = await previewResponse.json() as PreviewResult;
      if (!previewResponse.ok) throw new Error(previewData.error || '无法创建安全差异预览。');
      setPreview(previewData.files || []);
      setCanApply(Boolean(previewData.canApply));
      setRemoteBaseCommitSha(previewData.baseCommitSha || '');
      setEvents((previous) => [...previous, `差异预览完成：${previewData.files?.length || 0} 个文件。请逐项审核后再${remoteTarget ? '推送到新分支' : '应用'}。`]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '代码生成失败。');
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  }

  function stopCoding() {
    abortRef.current?.abort();
  }

  async function applyReviewedChanges() {
    const confirmMessage = remoteTarget
      ? `确认将 ${preview.length} 个文件提交并推送到 GitHub 新分支？不会修改默认分支或自动合并；推送可能触发 CI/Actions。`
      : `确认将 ${preview.length} 个文件写入本地工作区？此操作不会提交或推送 Git。`;
    if (!canApply || !preview.length || !window.confirm(confirmMessage)) return;
    setApplying(true);
    setError('');
    try {
      const originalHashes = Object.fromEntries(preview.map((file) => [file.path, file.originalHash]));
      const response = await fetch(remoteTarget ? '/api/coding/github/apply' : '/api/coding/apply', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(remoteTarget
          ? { repositoryUrl, baseCommitSha: remoteBaseCommitSha, changes }
          : { repositoryPath, changes, originalHashes }),
      });
      const result = await response.json() as { error?: string; applied?: string[]; branch?: string; branchUrl?: string; commitUrl?: string };
      if (!response.ok) throw new Error(result.error || (remoteTarget ? '推送新分支失败。' : '应用修改失败。'));
      setApplied(result.applied || []);
      if (remoteTarget) setRemotePush(result);
      setEvents((previous) => [...previous, remoteTarget
        ? `已推送 ${result.applied?.length || 0} 个文件到分支 ${result.branch || ''}。请检查 GitHub 分支并自行创建 Pull Request。`
        : `已应用 ${result.applied?.length || 0} 个文件。请运行测试并自行检查 Git diff。`]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '应用修改失败。');
    } finally {
      setApplying(false);
    }
  }

  useEffect(() => {
    if (!autoStartToken || autoStartHandled.current === autoStartToken) return;
    autoStartHandled.current = autoStartToken;
    setTask(initialTask);
    void startCoding(initialTask);
    onAutoStartConsumed?.();
  }, [autoStartToken]);

  return (
    <div className="content-wrap coding-wrap">
      <div className="page-heading coding-heading">
        <div><div className="eyebrow">AI 辅助开发 <span>·</span> 流式生成与人工审核</div><h1>AI 编码工作台</h1><p>实时查看模型输出，先预览文件差异，再由你确认是否写入本地工作区。</p></div>
        <div className="coding-safety"><span>⌑</span><div><b>默认不自动提交</b><small>{remoteTarget ? '审核后推送独立分支，不自动合并' : '本地写入需显式启用并确认'}</small></div></div>
      </div>

      <div className="coding-layout">
        <Card className="coding-controls card" role="region" aria-label="工作区与修改任务">
          <div className="card-heading"><div className="heading-icon input-icon">⌘</div><div><h2>工作区与修改任务</h2><p>文件路径指向运行 Next.js 的服务器</p></div></div>
          {repositoryUrl && <div className="coding-repo-note"><span>{remoteTarget ? 'GitHub 远程目标' : 'GitHub 仓库已连接'}</span><a href={repositoryUrl} target="_blank" rel="noreferrer">{repositoryUrl}</a><small>{remoteTarget ? '留空本地路径将预览并按需推送到新分支；不会直接更新默认分支。' : '当前填写了本地路径，修改将应用到服务器本地工作区。'}</small></div>}
          <label className="field-label" htmlFor="coding-path">本地项目路径（留空使用 GitHub 目标）</label>
          <input id="coding-path" className="text-input" value={repositoryPath} onChange={(event) => onRepositoryPathChange(event.target.value)} placeholder="例如：./android-ai-eng-reader" />
          <div className="repository-help">填写本地路径时只写入 WORKSPACE_ROOT 内的普通文本文件；留空且已连接 GitHub 时，将使用远程新分支预览/推送流程。敏感文件、依赖与构建目录会被拒绝。</div>
          <label className="field-label" htmlFor="coding-task">本次编码需求</label>
          <textarea id="coding-task" className="brief-input coding-task" value={task} onChange={(event) => setTask(event.target.value)} placeholder="例如：在主页面增加“工作流”Tab，并新增一个空状态页面；保持现有导航风格，同时补充对应测试。" />
          <div className="coding-actions"><button className="primary-button" onClick={() => startCoding()} disabled={streaming || applying}>{streaming ? <><span className="spinner" />AI 正在编码…</> : '开始生成代码'}<span>↗</span></button>{streaming && <button className="secondary-button" onClick={stopCoding}>停止</button>}</div>
          {error && <div className="notice" role="status"><span>ⓘ</span>{error}</div>}
          {applied.length > 0 && (remoteTarget && remotePush ? <div className="connection-success"><span>✓</span><div><b>已推送到新分支 {remotePush.branch}</b><small>{applied.join('、')}</small></div>{remotePush.branchUrl && <a href={remotePush.branchUrl} target="_blank" rel="noreferrer">查看分支</a>}</div> : <div className="connection-success"><span>✓</span><div><b>本地修改已应用</b><small>{applied.join('、')}</small></div></div>)}
          <div className="privacy-note"><span>⌑</span>DeepSeek 密钥仅在服务端读取。本地模式会从允许目录选取至多 24 个源码文件（总上下文不超过 96 KB，跳过敏感路径并遮盖常见凭据）发送到模型；返回的改动先显示实时记录和 diff，审核确认后才写入。</div>
        </Card>

        <Card className="coding-stream-card card" role="region" aria-label="实时活动与代码输出">
          <div className="document-top"><div className="doc-title"><div className="heading-icon doc-icon">⌁</div><div><h2>实时活动与代码输出</h2><p>{streaming ? '正在接收增量输出' : '生成时在此查看进度和返回内容'}</p></div></div><span className={`streaming-indicator ${streaming ? 'active' : ''}`}><i />{streaming ? 'LIVE' : 'IDLE'}</span></div>
          <div className="activity-list" aria-live="polite">{events.length ? events.map((event, index) => <div className="activity-item" key={`${event}-${index}`}><span className="activity-check">{index === events.length - 1 && streaming ? <i className="pulse-dot" /> : '✓'}</span><span>{event}</span></div>) : <div className="activity-empty">开始生成后，分析阶段与当前操作会显示在这里。这里只展示进度摘要，不展示隐藏推理过程。</div>}</div>
          <div className="stream-output-label"><span>模型增量输出</span><span>{output.length.toLocaleString()} 字符</span></div>
          <pre className="stream-output" aria-label="实时模型输出">{output || '代码文件 JSON 尚未生成。运行后会逐块显示模型输出。'}</pre>
        </Card>
      </div>

      {preview.length > 0 && <Card className="live-diff-section card" role="region" aria-label="文件差异预览">
        <div className="document-top diff-header"><div className="doc-title"><div className="heading-icon input-icon">±</div><div><h2>文件差异预览</h2><p>{preview.length} 个文件 · 逐项审核后才会写入</p></div></div><div className="diff-actions"><span className={canApply ? 'write-enabled' : 'write-disabled'}>{canApply ? remoteTarget ? '远程分支推送已启用' : '本地写入已启用' : remoteTarget ? 'GitHub 只读预览' : '只读预览'}</span><button className="continue-button" onClick={applyReviewedChanges} disabled={!canApply || applying || applied.length > 0}>{applying ? (remoteTarget ? '正在推送…' : '正在应用…') : applied.length ? (remoteTarget ? '已推送' : '已应用') : remoteTarget ? '确认并推送到新分支' : '确认应用修改'}</button></div></div>
        {!canApply && <div className="repository-help diff-help">{remoteTarget ? '当前为远程只读预览。可信服务端需设置 ENABLE_GITHUB_REPOSITORY_WRITES=true，并配置具有 Contents 读写权限且可推送到该仓库的 GITHUB_TOKEN。' : '当前只生成差异预览。若在可信的本地开发环境操作，可设置 ENABLE_CODE_WRITES=true 并重启服务后再应用。'}</div>}
        <div className="diff-files">{preview.map((file) => <article className="diff-file" key={file.path}><div className="diff-file-header"><div><b>{file.path}</b><small>{file.isNew ? '新增文件' : '修改文件'} · {file.reason}</small></div><span>{file.isNew ? 'ADD' : 'EDIT'}</span></div><pre>{file.diff.split('\n').map((line, index) => <span key={`${file.path}-${index}`} className={line.startsWith('+') && !line.startsWith('+++') ? 'diff-add' : line.startsWith('-') && !line.startsWith('---') ? 'diff-remove' : line.startsWith('@@') ? 'diff-hunk' : ''}>{line}{'\n'}</span>)}</pre></article>)}</div>
      </Card>}
    </div>
  );
}
