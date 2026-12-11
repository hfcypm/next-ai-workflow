import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Flowforge · AI 工作流',
  description: '把想法一步步变成可执行的开发计划。',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
