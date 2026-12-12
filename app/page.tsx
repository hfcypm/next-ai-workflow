'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import RepositoryTestPanel, { type RepositoryInspection } from './components/repository-test-panel';
import CodeWorkbench from './components/code-workbench';
import SettingsPanel from './settings-panel';
import { Badge } from '../components/ui/badge';

type Stage = {
  id: string;
  number: string;
  title: string;
  short: string;
  description: string;
  placeholder: string;
  prompt: string;
};

type StageState = { input: string; markdown: string; approved: boolean };
type SavedState = { id: string; projectName: string; current: number; repositoryPath: string; repositoryUrl: string; repoSummary: string; stages: Record<string, StageState> };
type WorkspaceBackup = { format: 'flowforge-backup'; version: 1; activeId: string; workflows: SavedState[] };

const stages: Stage[] = [
  {
    id: 'requirements', number: '01', title: '需求评审', short: '澄清目标与范围',
    description: '把业务想法拆解为清晰、可验证的产品需求。',
    placeholder: '描述你想解决的问题、目标用户、核心能力和已知限制……',
    prompt: '请整理需求评审文档。识别目标用户、问题背景、业务目标、功能范围、用户故事、验收标准、非功能需求、风险和待澄清问题。不要编造未提供的信息；不确定内容请标记为待确认。',
  },
  {
    id: 'design', number: '02', title: 'UI 设计检查', short: '检查页面与交互',
    description: '基于设计说明或页面描述，检查信息架构、状态和交互。',
    placeholder: '粘贴页面说明、设计规范、Figma 链接或截图描述。当前版本支持文字输入，后续可接入 Figma。',
    prompt: '请生成 UI 设计检查文档。梳理页面清单、页面层级、主要组件、关键交互、加载/空/错误状态、无障碍和响应式检查项，并指出与需求不一致或需要确认的设计问题。',
  },
  {
    id: 'codebase', number: '03', title: '项目理解', short: '梳理技术方案',
    description: '通过本地路径或 GitHub 仓库读取项目结构与关键文件。',
    placeholder: '补充项目目标、技术约定，或希望 AI 重点关注的内容……',
    prompt: '请结合用户背景和自动扫描到的目录树、项目说明及构建配置，生成项目理解文档。整理技术栈、系统结构、模块职责、主要数据流、关键接口、编码约定、可能影响范围和待进一步核实的问题。自动扫描信息可能不完整；明确区分已知事实与推测，不要声称读取过未提供的文件。',
  },
  {
    id: 'implementation', number: '04', title: '编码计划', short: '形成实施方案',
    description: '将已确认的需求、设计和技术背景转成可执行的编码计划。',
    placeholder: '补充本次开发的目标、优先级、技术约束或希望模型特别关注的事项。',
    prompt: '请根据前序已确认文档生成编码实施计划，包含目标、涉及模块、分步任务、建议修改的文件（如未知则标注待确认）、测试方案、风险与回滚考虑。此版本只产出计划，不会直接修改代码。',
  },
];

const STORAGE_KEY = 'flowforge-workspaces-v2';
const LEGACY_STORAGE_KEY = 'flowforge-workflow-v1';
const emptyStates = (): Record<string, StageState> => Object.fromEntries(stages.map((stage) => [stage.id, { input: '', markdown: '', approved: false }]));
const makeWorkflow = (projectName = '新建工作流'): SavedState => ({ id: crypto.randomUUID(), projectName, current: 0, repositoryPath: '', repositoryUrl: '', repoSummary: '', stages: emptyStates() });
const initialState: SavedState = { id: 'default', projectName: '新建工作流', current: 0, repositoryPath: '', repositoryUrl: '', repoSummary: '', stages: emptyStates() };

function normalizeWorkflow(value: unknown, index: number): SavedState | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<SavedState>;
  const stageData = candidate.stages && typeof candidate.stages === 'object' ? candidate.stages : {};
  const normalizedStages = emptyStates();
  for (const stage of stages) {
    const item = (stageData as Record<string, Partial<StageState>>)[stage.id];
    if (!item || typeof item !== 'object') continue;
    normalizedStages[stage.id] = {
      input: typeof item.input === 'string' ? item.input.slice(0, 100_000) : '',
      markdown: typeof item.markdown === 'string' ? item.markdown.slice(0, 100_000) : '',
      approved: Boolean(item.approved),
    };
  }
  return {
    id: typeof candidate.id === 'string' && candidate.id ? candidate.id : `imported-${index}-${crypto.randomUUID()}`,
    projectName: typeof candidate.projectName === 'string' && candidate.projectName.trim() ? candidate.projectName.trim().slice(0, 100) : `导入工作流 ${index + 1}`,
    current: Number.isInteger(candidate.current) ? Math.min(Math.max(candidate.current as number, 0), stages.length - 1) : 0,
    repositoryPath: typeof candidate.repositoryPath === 'string' ? candidate.repositoryPath.slice(0, 1000) : '',
    repositoryUrl: typeof candidate.repositoryUrl === 'string' ? candidate.repositoryUrl.slice(0, 500) : '',
    repoSummary: typeof candidate.repoSummary === 'string' ? candidate.repoSummary.slice(0, 25_000) : '',
    stages: normalizedStages,
  };
}

function makeDemoMarkdown(stage: Stage, input: string) {
  const source = input.trim() || '尚未提供额外背景。';
  const excerpt = source.length > 2500 ? `${source.slice(0, 2500)}\n\n（演示模式仅展示输入摘要片段；配置真实模型后可生成完整分析。）` : source;
  return `# ${stage.title}文档\n\n> 草稿 · 请检查并补充后再确认进入下一步。\n\n## 本阶段目标\n${stage.description}\n\n## 输入摘要\n${excerpt}\n\n## 初步结论\n- 已基于当前输入创建评审草稿。\n- 需要团队结合实际业务和项目约束复核本文件。\n\n## 建议检查项\n- [ ] 目标和范围是否准确\n- [ ] 是否遗漏关键场景或约束\n- [ ] 是否存在需要产品、设计或研发确认的问题\n\n## 待确认问题\n- 请补充当前输入中未明确的细节。\n\n## 下一步\n审阅并编辑本文档，确认后再进入「${stages[Math.min(stages.findIndex((item) => item.id === stage.id) + 1, stages.length - 1)].title}」。\n`;
}

export default function Home() {
  const [workflows, setWorkflows] = useState<SavedState[]>([initialState]);
  const [activeId, setActiveId] = useState(initialState.id);
  const [hydrated, setHydrated] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'demo' | 'live'>('demo');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [mainTab, setMainTab] = useState<'workflow' | 'test' | 'coding'>('workflow');
  const [codingHandoff, setCodingHandoff] = useState<{ token: string } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const saved = workflows.find((workflow) => workflow.id === activeId) || workflows[0] || initialState;

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<WorkspaceBackup>;
        const normalized = Array.isArray(parsed.workflows) ? parsed.workflows.map(normalizeWorkflow).filter((item): item is SavedState => Boolean(item)) : [];
        if (normalized.length) {
          setWorkflows(normalized);
          const selected = normalized.find((workflow) => workflow.id === parsed.activeId) || normalized[0];
          setActiveId(selected.id);
        }
      } else {
        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy) {
          const migrated = normalizeWorkflow({ ...JSON.parse(legacy), id: 'migrated-default' }, 0);
          if (migrated) {
            setWorkflows([migrated]);
            setActiveId(migrated.id);
          }
        }
      }
    } catch { /* Ignore invalid local data and start fresh. */ }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const backup: WorkspaceBackup = { format: 'flowforge-backup', version: 1, activeId, workflows };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(backup));
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      setNotice('浏览器存储空间不足，请先导出备份后清理部分文档。');
    }
  }, [workflows, activeId, hydrated]);

  function updateWorkflow(updater: (previous: SavedState) => SavedState) {
    setWorkflows((previous) => previous.map((workflow) => workflow.id === activeId ? updater(workflow) : workflow));
  }

  function createWorkflow() {
    const workflow = makeWorkflow(`新建工作流 ${workflows.length + 1}`);
    setWorkflows((previous) => [workflow, ...previous]);
    setActiveId(workflow.id);
    setNotice('已创建新工作流。');
  }

  function deleteWorkflow() {
    if (workflows.length < 2) {
      setNotice('至少保留一个工作流。');
      return;
    }
    if (!window.confirm(`确定删除「${saved.projectName}」及其所有本地草稿吗？此操作无法撤销。`)) return;
    const remaining = workflows.filter((workflow) => workflow.id !== activeId);
    setWorkflows(remaining);
    setActiveId(remaining[0].id);
    setNotice('工作流已删除。');
  }

  function exportWorkspace() {
    const backup: WorkspaceBackup = { format: 'flowforge-backup', version: 1, activeId, workflows };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `flowforge-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importWorkspace(file?: File) {
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('备份文件不能超过 5 MB。');
      const parsed = JSON.parse(await file.text()) as Partial<WorkspaceBackup>;
      if (parsed.format !== 'flowforge-backup' || parsed.version !== 1 || !Array.isArray(parsed.workflows)) throw new Error('文件格式不正确或版本不兼容。');
      const imported = parsed.workflows.map(normalizeWorkflow).filter((item): item is SavedState => Boolean(item));
      if (!imported.length) throw new Error('备份中没有可恢复的工作流。');
      const usedIds = new Set<string>();
      const unique = imported.map((workflow) => {
        const baseId = workflow.id;
        let id = baseId;
        let suffix = 1;
        while (usedIds.has(id)) id = `${baseId}-${suffix++}`;
        usedIds.add(id);
        return { ...workflow, id };
      });
      const selected = unique.find((workflow) => workflow.id === parsed.activeId) || unique[0];
      setWorkflows(unique);
      setActiveId(selected.id);
      setNotice(`已导入 ${unique.length} 个工作流。当前浏览器中的旧工作流已由备份替换。`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '备份导入失败。');
    } finally {
      if (importInput.current) importInput.current.value = '';
    }
  }

  async function scanRepository() {
    const repositoryPath = saved.repositoryPath.trim();
    if (!repositoryPath) {
      setNotice('请先填写服务器可访问的项目路径。');
      return;
    }
    setScanning(true);
    setNotice('');
    try {
      const response = await fetch('/api/repositories/scan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: repositoryPath }),
      });
      const data = await response.json() as { error?: string; summary?: string; fileCount?: number; truncated?: boolean; projectPath?: string };
      if (!response.ok) throw new Error(data.error || '项目扫描失败。');
      if (!data.summary) throw new Error('扫描结果为空，请检查路径。');
      updateWorkflow((previous) => ({ ...previous, repositoryPath, repositoryUrl: '', repoSummary: data.summary || '' }));
      setNotice(`已扫描 ${data.fileCount || 0} 个文件${data.truncated ? '（达到扫描上限，结果不完整）' : ''}，结果已附加到项目理解阶段。`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '项目扫描失败，请检查路径和权限。');
    } finally {
      setScanning(false);
    }
  }

  const activeIndex = Math.min(Math.max(saved.current, 0), stages.length - 1);
  const activeStage = stages[activeIndex];
  const activeState = saved.stages[activeStage.id] || { input: '', markdown: '', approved: false };
  const completeCount = useMemo(() => Object.values(saved.stages).filter((item) => item.approved).length, [saved.stages]);
  const progress = Math.round((completeCount / stages.length) * 100);
  const codingContext = stages.filter((stage) => stage.id !== 'implementation' && saved.stages[stage.id]?.approved).map((stage) => `## 已确认的${stage.title}\n${saved.stages[stage.id].markdown}`).join('\n\n').slice(0, 24_000);
  const approvedCodingPlan = saved.stages.implementation?.approved ? saved.stages.implementation.markdown : '';

  function updateActive(patch: Partial<StageState>) {
    updateWorkflow((previous) => ({ ...previous, stages: { ...previous.stages, [activeStage.id]: { ...previous.stages[activeStage.id], ...patch } } }));
  }

  async function generateDocument() {
    const scanContext = activeStage.id === 'codebase' ? saved.repoSummary : '';
    if (!activeState.input.trim() && !scanContext) {
      setNotice('先补充一些背景信息，或配置本地路径扫描项目，再生成文档。');
      return;
    }
    const stageInput = [activeState.input.trim(), scanContext].filter(Boolean).join('\n\n## 本地项目扫描结果\n');
    setGenerating(true);
    setNotice('');
    try {
      const context = stages.slice(0, activeIndex).map((stage) => {
        const item = saved.stages[stage.id];
        return item?.approved ? `\n\n## 已确认的${stage.title}文档\n${item.markdown}` : '';
      }).join('');
      const response = await fetch('/api/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: activeStage.title, prompt: activeStage.prompt, input: stageInput, context }),
      });
      if (!response.ok) throw new Error((await response.json()).error || '文档生成失败');
      const data = await response.json() as { markdown: string; mode: 'demo' | 'live' };
      updateActive({ markdown: data.markdown, approved: false });
      setMode(data.mode);
      setTab('write');
    } catch (error) {
      // Keep the first-run experience usable even when the API is not configured.
      const fallback = makeDemoMarkdown(activeStage, stageInput);
      updateActive({ markdown: fallback, approved: false });
      setMode('demo');
      setTab('write');
      setNotice(error instanceof Error ? `${error.message}，已为你创建可编辑的演示草稿。` : '已创建可编辑的演示草稿。');
    } finally {
      setGenerating(false);
    }
  }

  function approveAndContinue() {
    const finalStage = activeIndex === stages.length - 1;
    updateWorkflow((previous) => ({
      ...previous,
      current: Math.min(activeIndex + 1, stages.length - 1),
      stages: { ...previous.stages, [activeStage.id]: { ...previous.stages[activeStage.id], approved: true } },
    }));
    setShowConfirm(false);
    setTab('write');
    if (finalStage) setCodingHandoff({ token: crypto.randomUUID() });
    setMainTab(finalStage ? 'coding' : 'workflow');
  }

  function downloadMarkdown() {
    const blob = new Blob([activeState.markdown || `# ${activeStage.title}\n\n尚未生成文档。`], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeStage.id}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function resetWorkflow() {
    if (!window.confirm('确定清空当前工作流中的所有阶段草稿吗？此操作无法撤销。')) return;
    updateWorkflow((previous) => ({ ...previous, current: 0, stages: emptyStates() }));
    setNotice('当前工作流已重置。');
  }

  function applyRepository(repository: RepositoryInspection) {
    updateWorkflow((previous) => ({
      ...previous,
      projectName: previous.projectName === '新建工作流' ? repository.fullName : previous.projectName,
      current: stages.findIndex((stage) => stage.id === 'codebase'),
      repositoryPath: '',
      repositoryUrl: repository.repositoryUrl,
      repoSummary: repository.summary,
    }));
    setMainTab('workflow');
    setNotice(`已关联 ${repository.fullName}，仓库摘要已带入项目理解阶段。`);
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#top" aria-label="Flowforge 首页"><span className="brand-mark">f</span><span>flowforge<span className="brand-dot">.</span></span></a>
        <div className="workspace-label">工作区</div>
        <div className="project-row">
          <span className="project-icon">✳</span>
          <select className="project-select" aria-label="切换工作流" value={activeId} onChange={(event) => { setActiveId(event.target.value); setNotice(''); }}>
            {workflows.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.projectName}</option>)}
          </select>
          <button className="project-action add" onClick={createWorkflow} title="新建工作流" aria-label="新建工作流">＋</button>
          <button className="project-action remove" onClick={deleteWorkflow} title="删除当前工作流" aria-label="删除当前工作流">×</button>
        </div>
        <div className="nav-caption">工作流步骤</div>
        <nav className="step-nav" aria-label="工作流步骤">
          {stages.map((stage, index) => {
            const state = saved.stages[stage.id];
            return <button key={stage.id} className={`nav-step ${index === activeIndex ? 'selected' : ''} ${state?.approved ? 'done' : ''}`} onClick={() => { if (index <= activeIndex || state?.approved) { updateWorkflow((value) => ({ ...value, current: index })); setMainTab('workflow'); } }}>
              <span className="nav-step-icon">{state?.approved ? '✓' : stage.number}</span><span className="nav-step-copy"><b>{stage.title}</b><small>{stage.short}</small></span>{index === activeIndex && <span className="active-dot" />}
            </button>;
          })}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-note"><span className="sparkle">✦</span><b>循序渐进，思路清晰</b><p>每个阶段的结论都会沉淀成文档，确认后再继续。</p></div>
        <button className="reset-button" onClick={resetWorkflow}>↺ <span>重置工作流</span></button>
        <div className="profile"><div className="avatar">我</div><div><b>个人工作区</b><small>本地多工作流</small></div><span className="more">···</span></div>
      </aside>

      <section className="main-panel" id="top">
        <header className="topbar"><div className="breadcrumbs">工作区 <span>/</span> {saved.projectName} <span>/</span> <b>{mainTab === 'test' ? '测试工作流' : mainTab === 'coding' ? 'AI 编码工作台' : activeStage.title}</b></div><select className="mobile-project-picker" aria-label="切换工作流" value={activeId} onChange={(event) => { setActiveId(event.target.value); setNotice(''); }}>{workflows.map((workflow) => <option key={workflow.id} value={workflow.id}>{workflow.projectName}</option>)}</select><div className="top-actions"><span className={`save-status ${hydrated ? '' : 'muted'}`}><i />{hydrated ? '已自动保存' : '正在载入'}</span><button className="header-action" onClick={exportWorkspace} title="导出全部工作流备份">导出备份</button><button className="header-action" onClick={() => importInput.current?.click()} title="从 JSON 文件恢复工作流">导入备份</button><input ref={importInput} type="file" accept="application/json,.json" hidden onChange={(event) => importWorkspace(event.target.files?.[0])} /><SettingsPanel /><button className="help-button" title="帮助">?</button></div></header>
        <div className="main-tabbar" role="tablist" aria-label="主页面工作区">
          <button role="tab" aria-selected={mainTab === 'workflow'} className={mainTab === 'workflow' ? 'active' : ''} onClick={() => setMainTab('workflow')}>研发工作流</button>
          <button role="tab" aria-selected={mainTab === 'test'} className={mainTab === 'test' ? 'active' : ''} onClick={() => setMainTab('test')}>测试工作流 <Badge variant="secondary" className="tab-tag">仓库接入</Badge></button>
          <button role="tab" aria-selected={mainTab === 'coding'} className={mainTab === 'coding' ? 'active' : ''} onClick={() => setMainTab('coding')}>AI 编码 <Badge variant="secondary" className="tab-tag">实时差异</Badge></button>
        </div>
        {mainTab === 'workflow' ? <div className="content-wrap">
          <div className="page-heading"><div><div className="eyebrow">AI 产品研发工作流 <span>·</span> 阶段 {activeStage.number}</div><h1>{activeStage.title}</h1><p>{activeStage.description}</p></div><div className="progress-card"><div className="progress-label"><span>整体进度</span><b>{completeCount} <small>/ {stages.length} 阶段</small></b></div><div className="progress-track"><span style={{ width: `${progress}%` }} /></div><div className="progress-foot">{progress === 100 ? '工作流已完成' : '逐步确认，稳步推进'}</div></div></div>

          <div className="stepper" aria-label="阶段进度">{stages.map((stage, index) => <div key={stage.id} className={`stepper-item ${index === activeIndex ? 'current' : ''} ${saved.stages[stage.id]?.approved ? 'complete' : ''}`}><div className="stepper-node">{saved.stages[stage.id]?.approved ? '✓' : stage.number}</div><span>{stage.title}</span>{index < stages.length - 1 && <div className="stepper-line" />}</div>)}</div>

          <div className="workspace-grid">
            <section className="input-card card">
              <div className="card-heading"><div className="heading-icon input-icon">✎</div><div><h2>阶段输入</h2><p>提供背景，帮助 AI 理解你的目标</p></div><span className="required-pill">必填</span></div>
              <label className="field-label" htmlFor="project-name">工作流名称</label>
              <input id="project-name" className="text-input" value={saved.projectName} onChange={(event) => updateWorkflow((value) => ({ ...value, projectName: event.target.value.slice(0, 100) }))} placeholder="例如：客户管理系统改版" />
              {activeStage.id === 'codebase' && <div className="repository-config">
                <label className="field-label" htmlFor="repository-path">本地仓库路径</label>
                <div className="repository-path-row"><input id="repository-path" className="text-input" value={saved.repositoryPath} onChange={(event) => updateWorkflow((value) => ({ ...value, repositoryPath: event.target.value.slice(0, 1000) }))} placeholder="例如：/workspace/my-project 或 ./my-project" /><button className="scan-button" onClick={scanRepository} disabled={scanning}>{scanning ? <><span className="spinner" />扫描中</> : '扫描项目'}</button></div>
                <div className="repository-help">路径指向运行 Next.js 服务的机器；需启用本地扫描，仅扫描 WORKSPACE_ROOT 目录，不读取密钥文件。远程 GitHub 仓库请使用上方「测试工作流」标签。</div>
                {saved.repositoryUrl && <div className="scan-result"><span>✓</span>GitHub 仓库已连接：<a href={saved.repositoryUrl} target="_blank" rel="noreferrer">{saved.repositoryUrl}</a> <button className="inline-link" onClick={() => setMainTab('test')}>管理连接</button></div>}
                {saved.repoSummary && <div className="repository-help">项目摘要已附加到本阶段；重新连接或扫描可更新。</div>}
              </div>}
              <label className="field-label prompt-label" htmlFor="stage-input">{activeStage.title}背景</label>
              <textarea id="stage-input" className="brief-input" value={activeState.input} onChange={(event) => updateActive({ input: event.target.value })} placeholder={activeStage.placeholder} />
              <div className="input-foot"><span>{activeState.input.length} 字符</span><span>内容自动保存在当前浏览器</span></div>
              {notice && <div className="notice" role="status"><span>ⓘ</span>{notice}<button onClick={() => setNotice('')} aria-label="关闭提示">×</button></div>}
              <div className="generate-row"><div className="ai-badge"><span className="ai-spark">✦</span><span>AI 辅助整理</span></div><button className="primary-button" onClick={generateDocument} disabled={generating}>{generating ? <><span className="spinner" />正在生成…</> : <>{activeState.markdown ? '重新生成文档' : '生成阶段文档'}<span>↗</span></>}</button></div>
              <div className="privacy-note"><span>⌑</span>当前草稿保存在本机浏览器。接入真实模型时，输入内容将发送至配置的服务端模型。</div>
            </section>

            <section className="document-card card">
              <div className="document-top"><div className="doc-title"><div className="heading-icon doc-icon">▤</div><div><h2>阶段文档</h2><p>{activeState.markdown ? '审阅并完善 AI 生成的文档' : '生成后，文档会显示在这里'}</p></div></div><button className="icon-button" onClick={downloadMarkdown} title="下载 Markdown" disabled={!activeState.markdown}>⇩</button></div>
              <div className="doc-toolbar"><div className="tabs"><button className={tab === 'write' ? 'active' : ''} onClick={() => setTab('write')}>编辑文档</button><button className={tab === 'preview' ? 'active' : ''} onClick={() => setTab('preview')}>预览</button></div><div className={`mode-label ${mode}`}>{mode === 'live' ? <><i />真实模型</> : <><i />演示模式</>}</div></div>
              {tab === 'write' ? <textarea className="markdown-editor" aria-label="Markdown 文档编辑器" value={activeState.markdown} onChange={(event) => updateActive({ markdown: event.target.value, approved: false })} placeholder={`# ${activeStage.title}文档\n\n点击「生成阶段文档」开始创建。你也可以在这里直接编写 Markdown。`} /> : <article className="markdown-preview">{activeState.markdown ? renderMarkdown(activeState.markdown) : <div className="empty-preview"><div>▤</div><b>还没有阶段文档</b><p>填写左侧背景后，生成一份可编辑的 Markdown 草稿。</p></div>}</article>}
              <div className="doc-footer"><span><span className="file-icon">▤</span>{activeStage.id}.md</span><span>{activeState.markdown.length} 字符 <i /> Markdown</span></div>
            </section>
          </div>

          <div className="bottom-bar"><div className="bottom-hint"><span>✦</span>{activeIndex === stages.length - 1 && !activeState.approved ? '确认后会带入编码计划并尝试自动生成；若缺少模型或仓库信息会提示补充，生成结果仍需审核，不会自动写入或推送。' : activeState.approved ? '本阶段已确认。可以回看已完成内容。' : '确认前请检查文档内容，确认后将进入下一阶段。'}</div><div className="bottom-buttons"><button className="secondary-button" onClick={downloadMarkdown} disabled={!activeState.markdown}>下载 MD</button>{activeIndex > 0 && <button className="secondary-button" onClick={() => updateWorkflow((value) => ({ ...value, current: activeIndex - 1 }))}>上一步</button>}{activeIndex === stages.length - 1 && activeState.approved ? <button className="continue-button" onClick={() => setMainTab('coding')}>打开 AI 编码 <span>→</span></button> : <button className="continue-button" onClick={() => activeState.markdown.trim() ? setShowConfirm(true) : setNotice('请先生成或填写阶段文档，再确认继续。')}>{activeIndex === stages.length - 1 ? '确认并进入 AI 编码' : <>确认并进入下一步 <span>→</span></>}</button>}</div></div>
          <div className="roadmap-note"><span>⌁</span><div><b>当前版本说明</b><p>支持多工作流、本地自动保存、JSON 备份、GitHub 只读扫描和审核式 AI 编码。账号云同步、Figma 深度接入与自动执行代码仍待后续开发。</p></div></div>
        </div> : mainTab === 'test' ? <RepositoryTestPanel existingUrl={saved.repositoryUrl} existingSummary={saved.repoSummary} onUseRepository={applyRepository} /> : <CodeWorkbench repositoryPath={saved.repositoryPath} repositoryUrl={saved.repositoryUrl} repositorySummary={saved.repoSummary} workflowContext={codingContext} initialTask={approvedCodingPlan} autoStartToken={codingHandoff?.token} onAutoStartConsumed={() => setCodingHandoff(null)} onRepositoryPathChange={(repositoryPath) => updateWorkflow((previous) => ({ ...previous, repositoryPath }))} />}
      </section>

      {showConfirm && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowConfirm(false); }}><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title"><div className="modal-icon">✓</div><button className="modal-close" onClick={() => setShowConfirm(false)} aria-label="关闭">×</button><div className="modal-eyebrow">阶段确认</div><h2 id="confirm-title">{activeIndex === stages.length - 1 ? '确认计划并自动开始 AI 编码？' : '确认进入下一步？'}</h2><p>确认后，<b>{activeStage.title}</b>将标记为已完成。{activeIndex === stages.length - 1 ? '随后会将编码计划带入 AI 编码工作台并尝试自动开始生成；请先确认模型密钥和仓库摘要已配置。生成结果只生成 diff 供审核，不会自动写文件或推送。' : '你仍然可以随时返回查看和修改文档。'}</p><div className="confirm-file"><span>▤</span><div><b>{activeStage.id}.md</b><small>{activeState.markdown.length} 字符 · Markdown 文档</small></div><span className="checkmark">✓</span></div><div className="modal-actions"><button className="secondary-button" onClick={() => setShowConfirm(false)}>再检查一下</button><button className="continue-button" onClick={approveAndContinue}>{activeIndex === stages.length - 1 ? '确认并进入 AI 编码' : '确认并继续'} <span>→</span></button></div></section></div>}
    </main>
  );
}

function renderMarkdown(markdown: string) {
  return markdown.split('\n').map((line, index) => {
    if (line.startsWith('# ')) return <h1 key={index}>{line.slice(2)}</h1>;
    if (line.startsWith('## ')) return <h2 key={index}>{line.slice(3)}</h2>;
    if (line.startsWith('### ')) return <h3 key={index}>{line.slice(4)}</h3>;
    if (line.startsWith('> ')) return <blockquote key={index}>{line.slice(2)}</blockquote>;
    if (line.startsWith('- [ ] ')) return <p className="md-list" key={index}><span className="unchecked" />{line.slice(6)}</p>;
    if (line.startsWith('- ')) return <p className="md-list" key={index}><span className="bullet">•</span>{line.slice(2)}</p>;
    if (/^\d+\. /.test(line)) return <p className="md-list" key={index}>{line}</p>;
    if (!line.trim()) return <div className="md-space" key={index} />;
    return <p key={index}>{line}</p>;
  });
}
