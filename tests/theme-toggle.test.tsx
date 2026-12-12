import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import ThemeToggle from '../app/theme-toggle';

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.dataset.theme = 'light';
  document.documentElement.classList.remove('dark');
});

describe('theme toggle', () => {
  it('switches between light and dark and remembers the selection', async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    const toggle = screen.getByRole('button', { name: '切换到深色模式' });
    await user.click(toggle);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem('flowforge-theme')).toBe('dark');
    expect(screen.getByRole('button', { name: '切换到浅色模式' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '切换到浅色模式' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement).not.toHaveClass('dark');
    expect(localStorage.getItem('flowforge-theme')).toBe('light');
  });
});
