import type { Metadata } from 'next';
import './globals.css';
import './design-system.css';
import './settings-panel.css';

export const metadata: Metadata = {
  title: 'Flowforge · AI 工作流',
  description: '把想法一步步变成可执行的开发计划。',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try{const root=document.documentElement;let prefs={};try{prefs=JSON.parse(localStorage.getItem('flowforge-settings')||'{}')}catch{};const legacy=localStorage.getItem('flowforge-theme');const theme=['light','dark'].includes(prefs.appearance)?prefs.appearance:(legacy==='light'||legacy==='dark'?legacy:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'));const skins=['mono','ocean','forest','violet','rose'];root.dataset.theme=theme;root.dataset.skin=skins.includes(prefs.skin)?prefs.skin:'mono';root.dataset.fontSize=['small','medium','large'].includes(prefs.fontSize)?prefs.fontSize:'medium';root.classList.toggle('dark',theme==='dark')}catch{document.documentElement.dataset.theme='light';document.documentElement.dataset.skin='mono';document.documentElement.dataset.fontSize='medium'}" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
