import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Home from '../app/page';

const jsonResponse = (data: unknown) => ({ ok: true, status: 200, json: async () => data }) as Response;

describe('Flowforge end-to-end workflow', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/api/repositories/github')) {
        return jsonResponse({
          repositoryUrl: 'https://github.com/hfcypm/android-ai-eng-reader',
          fullName: 'hfcypm/android-ai-eng-reader',
          defaultBranch: 'main',
          isPrivate: false,
          fileCount: 242,
          sensitiveFileCount: 1,
          truncated: false,
          summary: 'Repo summary with MainActivity.kt source and redacted signing fields.',
        });
      }
      const payload = JSON.parse(String(init?.body || '{}')) as { stage?: string };
      return jsonResponse({ markdown: `# ${payload.stage || '阶段'}文档\n\n## 验收记录\n- [ ] 已由测试模拟生成`, mode: 'demo' });
    }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('walks all four stages, requires confirmation, and persists the completed workflow', async () => {
    const user = userEvent.setup();
    render(<Home />);

    const stages = [
      { title: '需求评审', input: '为销售团队设计线索管理工具。' },
      { title: 'UI 设计检查', input: '主页面使用底部导航，新增工作流空状态页面。' },
      { title: '项目理解', input: 'Android Java/Kotlin 多模块项目；本次只做新增入口和空页面。' },
      { title: '编码计划', input: '实现一个工作流 Tab 和空状态页面，并补充导航测试。' },
    ];

    for (const stage of stages) {
      expect(screen.getByRole('heading', { level: 1, name: stage.title })).toBeInTheDocument();
      await user.type(screen.getByLabelText(`${stage.title}背景`), stage.input);
      await user.click(screen.getByRole('button', { name: /生成阶段文档|重新生成文档/ }));
      await screen.findByDisplayValue(new RegExp(`# ${stage.title}文档`));

      const continueLabel = stage.title === '编码计划' ? /确认并进入 AI 编码/ : /确认并进入下一步/;
      await user.click(screen.getByRole('button', { name: continueLabel }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      await user.click(screen.getByRole('dialog').querySelector('.modal-actions .continue-button') as HTMLButtonElement);
    }

    expect(screen.getByRole('tab', { name: /AI 编码/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { level: 1, name: 'AI 编码工作台' })).toBeInTheDocument();
    expect(screen.getByLabelText('本次编码需求')).toHaveValue('# 编码计划文档\n\n## 验收记录\n- [ ] 已由测试模拟生成');
    expect(screen.getByRole('status')).toHaveTextContent('请先连接 GitHub 仓库');
    await user.click(screen.getByRole('tab', { name: /研发工作流/ }));
    expect(screen.getByRole('button', { name: /打开 AI 编码/ })).toBeInTheDocument();
    await waitFor(() => {
      const backup = JSON.parse(localStorage.getItem('flowforge-workspaces-v2') || '{}');
      expect(backup.workflows[0].stages.requirements.approved).toBe(true);
      expect(backup.workflows[0].stages.design.approved).toBe(true);
      expect(backup.workflows[0].stages.codebase.approved).toBe(true);
      expect(backup.workflows[0].stages.implementation.approved).toBe(true);
    });
    expect(global.fetch).toHaveBeenCalledTimes(4);
  });

  it('connects the sample repository from the Test Workflow tab and hands the summary to Project Understanding', async () => {
    const user = userEvent.setup();
    render(<Home />);

    await user.click(screen.getByRole('tab', { name: /测试工作流/ }));
    expect(screen.getByRole('heading', { level: 1, name: '测试工作流' })).toBeInTheDocument();
    expect(screen.getByLabelText('仓库地址')).toHaveValue('git@github.com:hfcypm/android-ai-eng-reader.git');

    await user.click(screen.getByRole('button', { name: '连接并测试' }));
    expect(await screen.findByText('仓库读取成功')).toBeInTheDocument();
    expect(screen.getByText(/发现疑似密钥文件/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /应用到当前工作流/ }));
    expect(screen.getByRole('heading', { level: 1, name: '项目理解' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('已关联 hfcypm/android-ai-eng-reader');
    await waitFor(() => {
      const backup = JSON.parse(localStorage.getItem('flowforge-workspaces-v2') || '{}');
      expect(backup.workflows[0].repositoryUrl).toBe('https://github.com/hfcypm/android-ai-eng-reader');
      expect(backup.workflows[0].repoSummary).toContain('MainActivity.kt');
    });
  });
});
