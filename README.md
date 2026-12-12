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
- GitHub 连接只允许 `github.com` HTTPS/SSH 地址；扫描读取目录树和少量关键文件，跳过依赖目录、符号链接和疑似密钥文件
- 可选远程写入：审核 diff 后只推送到新建的 Flowforge 分支，不直接更新默认分支或自动合并
- AI 编码工作台通过 DeepSeek 兼容 API 流式生成候选文件，展示实时输出和逐文件 diff
- 使用 Tailwind CSS v4 与 shadcn/ui 风格的可复用组件；顶栏「设置」可切换字体大小、黑白版和多套强调色皮肤，并记住用户选择
- 默认只读预览；仅在服务端设置 `ENABLE_CODE_WRITES=true` 且用户确认后，才可尝试写入 `WORKSPACE_ROOT` 内的本地文件
- 远程 GitHub 写入默认关闭；启用后需服务端写权限 Token 和用户逐文件确认，推送仅创建新分支；不自动运行生成代码或合并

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

# 本地文件写入默认关闭
ENABLE_CODE_WRITES=false

# GitHub Token 仅在服务端使用；远程推送需 fine-grained Contents Read/Write
GITHUB_TOKEN=your-server-side-token

# 远程仓库推送默认关闭；仅可信环境按需开启
ENABLE_GITHUB_REPOSITORY_WRITES=false
```

服务端密钥禁止使用 `NEXT_PUBLIC_` 前缀。文档生成的 OpenAI 兼容配置与编码工作台的 DeepSeek 配置独立。

## 配置本地项目仓库路径

项目理解阶段可以填写本地路径。该路径指 **运行 Next.js 服务的机器** 上的目录，不是访问者浏览器所在电脑的目录。扫描默认关闭；将 `.env.example` 复制为 `.env.local` 后，设置 `ENABLE_LOCAL_REPOSITORY_SCAN=true` 才会启用。默认只允许扫描 Next.js 项目目录之内的路径；如需扫描其他目录，可将 `WORKSPACE_ROOT` 设置为允许访问的父目录后重启服务。扫描会跳过 `.git`、依赖/构建目录、符号链接和 `.env`、密钥等文件，并限制最大扫描深度、文件数和读取大小。该功能应只对可信用户开放。

在 Arena 沙盒预览中，路径指沙盒容器内路径；它无法读取你个人电脑的磁盘。若要扫描本机项目，请在本机启动 Next.js 服务并配置本机路径。

## GitHub 仓库测试

主页面的「测试工作流」标签支持输入 GitHub HTTPS/SSH 地址。扫描需设置 `ENABLE_GITHUB_REPOSITORY_SCAN=true`；公开仓库可匿名读取，私有仓库需服务端 `GITHUB_TOKEN`。扫描跳过密钥/证书/签名文件，并脱敏常见凭据赋值。远程写入需额外设置 `ENABLE_GITHUB_REPOSITORY_WRITES=true`，并为 Token 授予目标仓库的 fine-grained `Contents: Read and write` 权限。写入仅创建新分支，不直接更改默认分支或自动合并；无账号系统时，只应在可信用户环境开启。

## AI 编码工作台注意事项

编码需要先在「项目理解」阶段生成项目摘要。若已连接 GitHub 仓库且本地路径留空，工作台会对远程仓库预览；如果填写服务器本地路径，则使用本地模式。

本地写入需 `ENABLE_CODE_WRITES=true`；远程推送需 `ENABLE_GITHUB_REPOSITORY_WRITES=true` 且服务端 `GITHUB_TOKEN` 有目标仓库的 Contents Read/Write 权限。两种模式都要求逐文件 diff 审核和二次确认。远程模式创建 `flowforge/ai-*` 新分支并推送一个提交，不会修改默认分支、自动合并或创建 PR；推送可能触发仓库 CI/Actions。每次最多 10 个文件（单文件 200 KB、总计 500 KB），拒绝路径穿越、符号链接、敏感文件和依赖/构建目录。

本地编码时，服务端会在 `WORKSPACE_ROOT` 范围内选取最多 24 个源码文件（总上下文不超过约 96 KB，跳过敏感路径并遮盖常见凭据）供模型参考；不会上传整个工作区。最终计划、任务和源码片段会发送到所配置的模型服务，生成结果先以实时输出和 diff 展示，需人工审核确认后才写入。请确认符合仓库的数据处理要求。详细操作说明见 [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md)。

## 测试与验证

```bash
npm test
npm run typecheck
npm run build
```

`npm test` 使用 Vitest + Testing Library，覆盖四阶段确认/自动保存、GitHub 测试标签到项目理解阶段的交接，以及本地/远程扫描的安全边界。完整手工步骤见 [`docs/TEST_CASES.md`](docs/TEST_CASES.md)，使用说明见 [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md)。

## 当前版本边界

这是阶段性原型：工作流数据保存在当前浏览器，不包含账号、数据库、跨设备同步、Figma 授权、后台任务队列或代码执行环境。GitHub 扫描只读；远程候选修改可经人工审核推送到新分支。无用户账号/授权体系时，远程写入只适用于可信环境。后续可加入持久化数据库、团队账号、Figma 接入及隔离的代码分析/测试执行环境。
