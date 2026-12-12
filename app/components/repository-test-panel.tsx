'use client';

import { useState } from 'react';

export type RepositoryInspection = {
  repositoryUrl: string;
  fullName: string;
  defaultBranch: string;
  isPrivate: boolean;
  fileCount: number;
  sensitiveFileCount: number;
  truncated: boolean;
  summary: string;
  canPush?: boolean;
  remoteWritesEnabled?: boolean;
};

type Props = {
  existingUrl: string;
  existingSummary: string;
  onUseRepository: (repository: RepositoryInspection) => void;
};

const exampleRepository = 'git@github.com:hfcypm/android-ai-eng-reader.git';

export default function RepositoryTestPanel({ existingUrl, existingSummary, onUseRepository }: Props) {
  const [repositoryUrl, setRepositoryUrl] = useState(existingUrl || exampleRepository);
  const [inspection, setInspection] = useState<RepositoryInspection | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function testConnection() {
    if (!repositoryUrl.trim()) {
      setError('请输入 GitHub 仓库地址。');
      return;
    }
    setLoading(true);
    setError('');
    setInspection(null);
    try {
      const response = await fetch('/api/repositories/github', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repositoryUrl: repositoryUrl.trim() }),
      });
      const result = await response.json() as RepositoryInspection & { error?: string };
      if (!response.ok) throw new Error(result.error || '连接仓库失败。');
      setInspection(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '连接仓库失败，请稍后重试。');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="content-wrap test-workflow-wrap">
      <div className="page-heading test-heading">
        <div><div className="eyebrow">工作流验证 <span>·</span> GitHub 公开仓库</div><h1>测试工作流</h1><p>连接示例 Android 项目，验证仓库读取与项目理解流程。</p></div>
        <div className="test-status-card"><span className="status-orb">⌘</span><div><b>{inspection?.canPush && inspection.remoteWritesEnabled ? '可推送到新分支' : '默认只读连接'}</b><small>{inspection?.canPush && inspection.remoteWritesEnabled ? '审核确认后创建分支并推送' : '写入需服务器开启并配置写权限 Token'}</small></div></div>
      </div>

      <div className="test-grid">
        <section className="test-connect-card card">
          <div className="card-heading"><div className="heading-icon doc-icon">⌘</div><div><h2>连接 GitHub 仓库</h2><p>支持 GitHub HTTPS 和 SSH 仓库地址</p></div><span className="required-pill">测试项目</span></div>
          <label className="field-label" htmlFor="github-repository-url">仓库地址</label>
          <div className="repository-path-row"><input id="github-repository-url" className="text-input" value={repositoryUrl} onChange={(event) => setRepositoryUrl(event.target.value)} placeholder="git@github.com:owner/repository.git" /><button className="scan-button" onClick={testConnection} disabled={loading}>{loading ? <><span className="spinner" />连接中</> : '连接并测试'}</button></div>
          <div className="repository-help">示例：git@github.com:hfcypm/android-ai-eng-reader.git。公开仓库可匿名只读扫描；私有仓库需服务端配置 GITHUB_TOKEN。AI 修改会先预览 diff；启用远程写入后仅推送到新分支，不会直接改默认分支。</div>
          {error && <div className="notice" role="status"><span>ⓘ</span>{error}</div>}
          {inspection && <div className="connection-success"><span>✓</span><div><b>仓库读取成功</b><small>{inspection.fileCount} 个文件 · 默认分支 {inspection.defaultBranch}{inspection.truncated ? ' · 目录树部分截取' : ''}</small></div></div>}
          {inspection && inspection.sensitiveFileCount > 0 && <div className="sensitive-warning"><b>安全提醒：发现疑似密钥文件</b><p>目录中有 {inspection.sensitiveFileCount} 个敏感文件路径。文件内容未读取，也不会发送给模型；建议确认是否误提交并轮换相关密钥。</p></div>}
          {existingUrl && <div className="currently-linked"><span>当前工作流已关联</span><a href={existingUrl} target="_blank" rel="noreferrer">{existingUrl}</a>{existingSummary && <small>已有项目扫描摘要</small>}</div>}
          <div className="test-actions"><button className="secondary-button" onClick={() => setRepositoryUrl(exampleRepository)}>填入示例仓库</button>{inspection && <button className="continue-button" onClick={() => onUseRepository(inspection)}>应用到当前工作流 <span>→</span></button>}</div>
        </section>

        <section className="test-flow-card card">
          <div className="card-heading"><div className="heading-icon input-icon">✦</div><div><h2>测试步骤</h2><p>验证从仓库连接到项目理解的流程</p></div></div>
          <div className="test-steps">
            <div><span className={inspection ? 'finished' : 'step-number'}>{inspection ? '✓' : '1'}</span><div><b>连接仓库</b><small>校验 GitHub 仓库并读取默认分支</small></div></div>
            <div><span className={inspection ? 'finished' : 'step-number'}>{inspection ? '✓' : '2'}</span><div><b>安全扫描</b><small>读取目录树和少量关键源文件，跳过密钥</small></div></div>
            <div><span className={inspection ? 'step-number' : 'step-number'}>3</span><div><b>进入项目理解</b><small>将只读摘要带入现有四阶段工作流</small></div></div>
          </div>
          <div className="security-callout"><b>安全说明</b><p>当前限定 github.com。仓库扫描只读；开启写入后，AI 修改仍需审核，并只会提交到新分支，不会自动合并。推送可能触发仓库 CI/Actions。</p></div>
        </section>
      </div>

      {inspection && <section className="repository-result card">
        <div className="document-top"><div className="doc-title"><div className="heading-icon input-icon">▤</div><div><h2>{inspection.fullName}</h2><p>{inspection.isPrivate ? '私有仓库' : '公开仓库'} · {inspection.defaultBranch} 分支 · 已读取项目结构</p></div></div><a className="icon-button external-link" href={inspection.repositoryUrl} target="_blank" rel="noreferrer" title="在 GitHub 打开仓库">↗</a></div>
        <div className="repo-summary-preview"><pre>{inspection.summary}</pre></div>
        <div className="repo-result-footer"><span>敏感文件与依赖目录已跳过，摘要上限 25 KB</span><button className="continue-button" onClick={() => onUseRepository(inspection)}>使用此仓库进入项目理解 <span>→</span></button></div>
      </section>}
    </div>
  );
}
