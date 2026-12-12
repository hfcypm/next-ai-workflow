# Flowforge · AI 工作流平台 MVP

基于 Next.js App Router 的中文 AI 产品研发工作流原型，包含需求评审、UI 设计检查、项目理解、编码计划四阶段流程，以及独立的 AI 编码工作台。工作流负责沉淀并确认 Markdown 产物；编码工作台支持流式生成候选文件、预览 diff，并在服务端显式启用后经人工确认写入本地工作区。

## 已实现

- 四阶段工作流导航、进度条和阶段确认弹窗
- Markdown 草稿生成、编辑、预览和下载
- 浏览器 `localStorage` 自动保存，支持创建、切换、重命名和删除多个工作流
- 支持将全部工作流导出为 JSON 备份，并从备份恢复（导入会替换当前浏览器数据）
- 从旧版单工作流存储自动迁移
- 可选的 OpenAI 兼容 Chat Completions 服务端接入
- 未配置模型密钥时自动进入演示模式，方便体验主流程
- 项目理解阶段支持服务端本地路径扫描，也有独立的「测试工作流」标签用于连接 GitHub 仓库并检查项目结构
- GitHub 连接只允许 `github.com` HTTPS/SSH 地址，以只读方式读取目录树和少量关键文件；跳过依赖目录、符号链接和疑似密钥文件
- AI 编码工作台通过 DeepSeek 兼容 API 流式生成候选文件，展示实时输出和逐文件 diff
- 使用 Tailwind CSS v4 与 shadcn/ui 风格的可复用组件；顶栏「设置」可切换字体大小、黑白版和多套强调色皮肤，并记住用户选择
- 默认只读预览；仅在服务端设置 `ENABLE_CODE_WRITES=true` 且用户确认后，才可尝试写入 `WORKSPACE_ROOT` 内的本地文件
- 远程 GitHub 仓库仍只读；不执行仓库脚本、不自动运行生成代码、不自动提交或推送

## 本地启动

```bash
npm ci
npm run dev
```

访问 http://localhost:3000。

## 配置真实模型（可选）

复制 `.env.example` 为 `.env.local`，按需要设置服务端环境变量后重启服务：

```env
# 文档生成
OPENAI_API_KEY=your-server-side-api-key
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini

# AI 编码流式生成
DEEPSEEK_API_KEY=your-server-side-api-key
DEEPSEEK_BASE_URL=https://api.deepseek.com/v1
DEEPSEEK_MODEL=deepseek-chat

# 文件写入默认关闭；仅可信本地环境人工审核后按需开启
ENABLE_CODE_WRITES=false
```

服务端密钥禁止使用 `NEXT_PUBLIC_` 前缀。文档生成的 OpenAI 兼容配置与编码工作台的 DeepSeek 配置独立。

## 配置本地项目仓库路径

项目理解阶段可以填写本地路径。该路径指 **运行 Next.js 服务的机器** 上的目录，不是访问者浏览器所在电脑的目录。扫描默认关闭；将 `.env.example` 复制为 `.env.local` 后，设置 `ENABLE_LOCAL_REPOSITORY_SCAN=true` 才会启用。默认只允许扫描 Next.js 项目目录之内的路径；如需扫描其他目录，可将 `WORKSPACE_ROOT` 设置为允许访问的父目录后重启服务。扫描会跳过 `.git`、依赖/构建目录、符号链接和 `.env`、密钥等文件，并限制最大扫描深度、文件数和读取大小。该功能应只对可信用户开放。

在 Arena 沙盒预览中，路径指沙盒容器内路径；它无法读取你个人电脑的磁盘。若要扫描本机项目，请在本机启动 Next.js 服务并配置本机路径。

## GitHub 仓库测试

主页面的「测试工作流」标签支持输入 GitHub HTTPS/SSH 地址。默认关闭；复制 `.env.example` 为 `.env.local` 并设置 `ENABLE_GITHUB_REPOSITORY_SCAN=true` 后才启用。公开仓库可直接只读检查；私有仓库需在服务端配置最小权限的只读 `GITHUB_TOKEN`。扫描不会执行仓库脚本，且会排除密钥/证书/签名文件，并脱敏常见凭据赋值。应用到当前工作流后，安全摘要会作为「项目理解」阶段的背景。无账号系统时，只应在可信用户环境启用。

## AI 编码工作台注意事项

编码需要先在「项目理解」阶段生成项目摘要，并在编码页指定 Next.js 服务机器上的本地仓库路径；目标必须位于 `WORKSPACE_ROOT` 内（默认 Next.js 项目目录）。GitHub URL 只能用于只读扫描，需要先克隆到服务器本地才能预览/应用候选修改。

写入默认关闭。保持 `ENABLE_CODE_WRITES=false` 时可生成并查看 diff，但不能写文件；可信环境显式设置为 `true` 并重启后，用户仍需确认应用。每次最多 10 个文件（单文件 200 KB、总计 500 KB），拒绝路径穿越、符号链接、敏感文件和依赖/构建目录。不会自动运行测试、提交或推送，请应用后自行检查 Git diff 并运行项目测试。

当前模型上下文包含用户任务和项目理解摘要，不会自动读取整个工作区源码。请在任务描述中提供必要上下文并移除敏感信息。任务、摘要和相关文本会发送到所配置的模型服务；请确认符合仓库的数据处理要求。详细操作说明见 [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md)。

## 测试与验证

```bash
npm test
npm run typecheck
npm run build
```

`npm test` 使用 Vitest + Testing Library，覆盖四阶段确认/自动保存、GitHub 测试标签到项目理解阶段的交接，以及本地/远程扫描的安全边界。完整手工步骤见 [`docs/TEST_CASES.md`](docs/TEST_CASES.md)，使用说明见 [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md)。

## 当前版本边界

这是阶段性原型：工作流数据保存在当前浏览器，不包含账号、数据库、跨设备同步、Figma 授权、后台任务队列或代码执行环境。GitHub 仓库只做只读扫描；本地工作区候选文件写入需要服务端显式启用并由用户确认。私有仓库需要在服务端配置只读 `GITHUB_TOKEN`。后续可加入持久化数据库、团队账号、Figma 接入及隔离的代码分析/测试执行环境。
