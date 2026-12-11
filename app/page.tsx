'use client';

import { useEffect, useMemo, useState } from 'react';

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
type SavedState = { projectName: string; current: number; stages: Record<string, StageState> };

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
    description: '先通过人工提供的技术背景建立项目理解；仓库连接将在后续阶段加入。',
    placeholder: '描述当前项目的技术栈、目录结构、关键模块、接口约定，或粘贴相关代码片段。仓库接入暂未启用。',
    prompt: '请生成项目理解文档。根据输入整理技术栈、系统结构、模块职责、主要数据流、关键接口、编码约定、可能影响范围和待进一步核实的问题。明确区分已知事实与推测。',
  },
  {
    id: 'implementation', number: '04', title: '编码计划', short: '形成实施方案',
    description: '将已确认的需求、设计和技术背景转成可执行的编码计划。',
    placeholder: '补充本次开发的目标、优先级、技术约束或希望模型特别关注的事项。',
    prompt: '请根据前序已确认文档生成编码实施计划，包含目标、涉及模块、分步任务、建议修改的文件（如未知则标注待确认）、测试方案、风险与回滚考虑。此版本只产出计划，不会直接修改代码。',
  },
];

const emptyStates = (): Record<string, StageState> => Object.fromEntries(stages.map((stage) => [stage.id, { input: '', markdown: '', approved: false }]));
const initialState: SavedState = { projectName: '新建工作流', current: 0, stages: emptyStates() };

function makeDemoMarkdown(stage: Stage, input: string) {
  const excerpt = input.trim() || '尚未提供额外背景。';
  return `# ${stage.title}文档\n\n> 草稿 · 请检查并补充后再确认进入下一步。\n\n## 本阶段目标\n${stage.description}\n\n## 输入摘要\n${excerpt}\n\n## 初步结论\n- 已基于当前输入创建评审草稿。\n- 需要团队结合实际业务和项目约束复核本文件。\n\n## 建议检查项\n- [ ] 目标和范围是否准确\n- [ ] 是否遗漏关键场景或约束\n- [ ] 是否存在需要产品、设计或研发确认的问题\n\n## 待确认问题\n- 请补充当前输入中未明确的细节。\n\n## 下一步\n审阅并编辑本文档，确认后再进入「${stages[Math.min(stages.findIndex((item) => item.id === stage.id) + 1, stages.length - 1)].title}」。\n`;
}

export default function Home() {
  const [saved, setSaved] = useState<SavedState>(initialState);
  const [hydrated, setHydrated] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'demo' | 'live'>('demo');
  const [tab, setTab] = useState<'write' | 'preview'>('write');

  useEffect(() => {
    try {
      const stored = localStorage.getItem('flowforge-workflow-v1');
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<SavedState>;
        setSaved({ ...initialState, ...parsed, stages: { ...emptyStates(), ...(parsed.stages || {}) } });
      }
    } catch { /* Ignore invalid local draft and start fresh. */ }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) localStorage.setItem('flowforge-workflow-v1', JSON.stringify(saved));
  }, [saved, hydrated]);

  const activeIndex = Math.min(Math.max(saved.current, 0), stages.length - 1);
  const activeStage = stages[activeIndex];
  const activeState = saved.stages[activeStage.id] || { input: '', markdown: '', approved: false };
  const completeCount = useMemo(() => Object.values(saved.stages).filter((item) => item.approved).length, [saved.stages]);
  const progress = Math.round((completeCount / stages.length) * 100);

  function updateActive(patch: Partial<StageState>) {
    setSaved((previous) => ({ ...previous, stages: { ...previous.stages, [activeStage.id]: { ...previous.stages[activeStage.id], ...patch } } }));
  }

  async function generateDocument() {
    if (!activeState.input.trim()) {
      setNotice('先补充一些背景信息，再生成本阶段文档。');
      return;
    }
    setGenerating(true);
    setNotice('');
    try {
      const context = stages.slice(0, activeIndex).map((stage) => {
        const item = saved.stages[stage.id];
        return item?.approved ? `\n\n## 已确认的${stage.title}文档\n${item.markdown}` : '';
      }).join('');
      const response = await fetch('/api/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: activeStage.title, prompt: activeStage.prompt, input: activeState.input, context }),
      });
      if (!response.ok) throw new Error((await response.json()).error || '文档生成失败');
      const data = await response.json() as { markdown: string; mode: 'demo' | 'live' };
      updateActive({ markdown: data.markdown, approved: false });
      setMode(data.mode);
      setTab('write');
    } catch (error) {
      // Keep the first-run experience usable even when the API is not configured.
      const fallback = makeDemoMarkdown(activeStage, activeState.input);
      updateActive({ markdown: fallback, approved: false });
      setMode('demo');
      setTab('write');
      setNotice(error instanceof Error ? `${error.message}，已为你创建可编辑的演示草稿。` : '已创建可编辑的演示草稿。');
    } finally {
      setGenerating(false);
    }
  }

  function approveAndContinue() {
    updateActive({ approved: true });
    setSaved((previous) => ({ ...previous, current: Math.min(activeIndex + 1, stages.length - 1) }));
    setShowConfirm(false);
    setTab('write');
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
    if (!window.confirm('确定清空本地工作流和所有草稿吗？此操作无法撤销。')) return;
    setSaved(initialState);
    setNotice('工作流已重置。');
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#top" aria-label="Flowforge 首页"><span className="brand-mark">f</span><span>flowforge<span className="brand-dot">.</span></span></a>
        <div className="workspace-label">工作区</div>
        <button className="project-card" onClick={() => { const name = window.prompt('给这个工作流起个名字', saved.projectName); if (name?.trim()) setSaved((value) => ({ ...value, projectName: name.trim() })); }}>
          <span className="project-icon">✳</span><span className="project-name">{saved.projectName}</span><span className="chevron">⌄</span>
        </button>
        <div className="nav-caption">工作流步骤</div>
        <nav className="step-nav" aria-label="工作流步骤">
          {stages.map((stage, index) => {
            const state = saved.stages[stage.id];
            return <button key={stage.id} className={`nav-step ${index === activeIndex ? 'selected' : ''} ${state?.approved ? 'done' : ''}`} onClick={() => { if (index <= activeIndex || state?.approved) setSaved((value) => ({ ...value, current: index })); }}>
              <span className="nav-step-icon">{state?.approved ? '✓' : stage.number}</span><span className="nav-step-copy"><b>{stage.title}</b><small>{stage.short}</small></span>{index === activeIndex && <span className="active-dot" />}
            </button>;
          })}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-note"><span className="sparkle">✦</span><b>循序渐进，思路清晰</b><p>每个阶段的结论都会沉淀成文档，确认后再继续。</p></div>
        <button className="reset-button" onClick={resetWorkflow}>↺ <span>重置工作流</span></button>
        <div className="profile"><div className="avatar">我</div><div><b>个人工作区</b><small>本地草稿模式</small></div><span className="more">···</span></div>
      </aside>

      <section className="main-panel" id="top">
        <header className="topbar"><div className="breadcrumbs">工作区 <span>/</span> {saved.projectName} <span>/</span> <b>{activeStage.title}</b></div><div className="top-actions"><span className={`save-status ${hydrated ? '' : 'muted'}`}><i />{hydrated ? '已自动保存' : '正在载入'}</span><button className="help-button" title="帮助">?</button></div></header>
        <div className="content-wrap">
          <div className="page-heading"><div><div className="eyebrow">AI 产品研发工作流 <span>·</span> 阶段 {activeStage.number}</div><h1>{activeStage.title}</h1><p>{activeStage.description}</p></div><div className="progress-card"><div className="progress-label"><span>整体进度</span><b>{completeCount} <small>/ {stages.length} 阶段</small></b></div><div className="progress-track"><span style={{ width: `${progress}%` }} /></div><div className="progress-foot">{progress === 100 ? '工作流已完成' : '逐步确认，稳步推进'}</div></div></div>

          <div className="stepper" aria-label="阶段进度">{stages.map((stage, index) => <div key={stage.id} className={`stepper-item ${index === activeIndex ? 'current' : ''} ${saved.stages[stage.id]?.approved ? 'complete' : ''}`}><div className="stepper-node">{saved.stages[stage.id]?.approved ? '✓' : stage.number}</div><span>{stage.title}</span>{index < stages.length - 1 && <div className="stepper-line" />}</div>)}</div>

          <div className="workspace-grid">
            <section className="input-card card">
              <div className="card-heading"><div className="heading-icon input-icon">✎</div><div><h2>阶段输入</h2><p>提供背景，帮助 AI 理解你的目标</p></div><span className="required-pill">必填</span></div>
              <label className="field-label" htmlFor="project-name">工作流名称</label>
              <input id="project-name" className="text-input" value={saved.projectName} onChange={(event) => setSaved((value) => ({ ...value, projectName: event.target.value }))} placeholder="例如：客户管理系统改版" />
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

          <div className="bottom-bar"><div className="bottom-hint"><span>✦</span>{activeState.approved ? '本阶段已确认。可以回看已完成内容。' : '确认前请检查文档内容，确认后将进入下一阶段。'}</div><div className="bottom-buttons"><button className="secondary-button" onClick={downloadMarkdown} disabled={!activeState.markdown}>下载 MD</button>{activeIndex > 0 && <button className="secondary-button" onClick={() => setSaved((value) => ({ ...value, current: activeIndex - 1 }))}>上一步</button>}<button className="continue-button" onClick={() => activeState.markdown.trim() ? setShowConfirm(true) : setNotice('请先生成或填写阶段文档，再确认继续。')} disabled={activeIndex === stages.length - 1 && activeState.approved}>{activeIndex === stages.length - 1 ? (activeState.approved ? '工作流已完成 ✓' : '确认完成') : <>确认并进入下一步 <span>→</span></>}</button></div></div>
          <div className="roadmap-note"><span>⌁</span><div><b>当前版本说明</b><p>支持流程推进、Markdown 草稿编辑和本地自动保存。Figma、代码仓库连接及自动修改代码将在后续版本逐步接入。</p></div></div>
        </div>
      </section>

      {showConfirm && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowConfirm(false); }}><section className="confirm-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title"><div className="modal-icon">✓</div><button className="modal-close" onClick={() => setShowConfirm(false)} aria-label="关闭">×</button><div className="modal-eyebrow">阶段确认</div><h2 id="confirm-title">确认进入下一步？</h2><p>确认后，<b>{activeStage.title}</b>将标记为已完成。你仍然可以随时返回查看和修改文档。</p><div className="confirm-file"><span>▤</span><div><b>{activeStage.id}.md</b><small>{activeState.markdown.length} 字符 · Markdown 文档</small></div><span className="checkmark">✓</span></div><div className="modal-actions"><button className="secondary-button" onClick={() => setShowConfirm(false)}>再检查一下</button><button className="continue-button" onClick={approveAndContinue}>{activeIndex === stages.length - 1 ? '确认完成' : '确认并继续'} <span>→</span></button></div></section></div>}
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
