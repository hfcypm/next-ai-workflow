# Flowforge · AI 工作流平台 MVP

基于 Next.js App Router 的中文工作流原型，当前覆盖需求评审、UI 设计检查、项目背景理解和编码计划四个阶段。

## 已实现

- 四阶段工作流导航、进度条和阶段确认弹窗
- Markdown 草稿生成、编辑、预览和下载
- 浏览器 `localStorage` 自动保存
- 可选的 OpenAI 兼容 Chat Completions 服务端接入
- 未配置模型密钥时自动进入演示模式，方便体验主流程
- 当前不连接 Git 仓库、不执行或修改项目代码；代码理解阶段通过手动提供背景信息完成

## 本地启动

```bash
npm install
npm run dev
```

访问 http://localhost:3000。

## 配置真实模型（可选）

复制 `.env.example` 为 `.env.local`，设置服务端环境变量后重启开发服务器：

```env
OPENAI_API_KEY=your-server-side-api-key
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

`OPENAI_BASE_URL` 可替换为兼容 OpenAI Chat Completions API 的服务地址。密钥只在 Next.js 服务端读取，禁止使用 `NEXT_PUBLIC_` 前缀。

## 当前版本边界

这是第一阶段原型：工作流数据保存在当前浏览器，不包含账号、数据库、跨设备同步、Figma 授权、仓库导入、后台任务队列或自动代码执行。后续可以依次加入持久化数据库、团队账号、Figma 接入，再实现 Git 仓库连接与隔离的代码分析/执行环境。
