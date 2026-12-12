import type { Metadata } from 'next';
import './globals.css';
import './design-system.css';

export const metadata: Metadata = {
  title: 'Flowforge · AI 工作流',
  description: '把想法一步步变成可执行的开发计划。',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try{const saved=localStorage.getItem('flowforge-theme');const theme=saved==='dark'||saved==='light'?saved:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=theme;if(theme==='dark')document.documentElement.classList.add('dark')}catch{document.documentElement.dataset.theme='light'}" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
