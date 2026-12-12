import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import SettingsPanel from '../app/settings-panel';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.dataset.theme = 'light';
  document.documentElement.dataset.skin = 'mono';
  document.documentElement.dataset.fontSize = 'medium';
  document.documentElement.classList.remove('dark');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.dataset.theme = 'light';
  document.documentElement.dataset.skin = 'mono';
  document.documentElement.dataset.fontSize = 'medium';
  document.documentElement.classList.remove('dark');
});

describe('settings panel', () => {
  it('sets appearance, accent skin, and font size and remembers them together', async () => {
    const user = userEvent.setup();
    render(<SettingsPanel />);

    await user.click(screen.getByRole('button', { name: '设置' }));
    expect(screen.getByRole('dialog', { name: '外观设置' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /深色版/ }));
    await user.click(screen.getByRole('radio', { name: /海洋蓝/ }));
    await user.click(screen.getByRole('radio', { name: /大/ }));

    expect(document.documentElement).toHaveClass('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.skin).toBe('ocean');
    expect(document.documentElement.dataset.fontSize).toBe('large');
    expect(localStorage.getItem('flowforge-theme')).toBe('dark');
    expect(JSON.parse(localStorage.getItem('flowforge-settings') || '{}')).toEqual({
      appearance: 'dark', skin: 'ocean', fontSize: 'large',
    });

    await user.click(screen.getByRole('button', { name: '完成' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
