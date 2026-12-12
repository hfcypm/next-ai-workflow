'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '../components/ui/button';

export default function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.dataset.theme === 'dark');
  }, []);

  function toggleTheme() {
    const next = !dark;
    const root = document.documentElement;
    root.dataset.theme = next ? 'dark' : 'light';
    root.classList.toggle('dark', next);
    try { localStorage.setItem('flowforge-theme', next ? 'dark' : 'light'); } catch { /* Theme still applies for this session. */ }
    setDark(next);
  }

  return (
    <Button
      variant="outline"
      size="icon-sm"
      className="theme-toggle"
      onClick={toggleTheme}
      aria-label={dark ? '切换到浅色模式' : '切换到深色模式'}
      title={dark ? '切换到浅色模式' : '切换到深色模式'}
    >
      {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
    </Button>
  );
}
