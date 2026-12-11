# Flowforge · AI 工作流平台 MVP

基于 Next.js App Router 的中文工作流原型，当前覆盖需求评审、UI 设计检查、项目背景理解和编码计划四个阶段。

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
- 当前不执行仓库脚本、不修改远程仓库或项目代码

## 本地启动

```bash
npm ci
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

## 配置本地项目仓库路径

项目理解阶段可以填写本地路径。该路径指 **运行 Next.js 服务的机器** 上的目录，不是访问者浏览器所在电脑的目录。扫描默认关闭；将 `.env.example` 复制为 `.env.local` 后，设置 `ENABLE_LOCAL_REPOSITORY_SCAN=true` 才会启用。默认只允许扫描 Next.js 项目目录之内的路径；如需扫描其他目录，可将 `WORKSPACE_ROOT` 设置为允许访问的父目录后重启服务。扫描会跳过 `.git`、依赖/构建目录、符号链接和 `.env`、密钥等文件，并限制最大扫描深度、文件数和读取大小。该功能应只对可信用户开放。

在 Arena 沙盒预览中，路径指沙盒容器内路径；它无法读取你个人电脑的磁盘。若要扫描本机项目，请在本机启动 Next.js 服务并配置本机路径。

## GitHub 仓库测试

主页面的「测试工作流」标签支持输入 GitHub HTTPS/SSH 地址。默认关闭；复制 `.env.example` 为 `.env.local` 并设置 `ENABLE_GITHUB_REPOSITORY_SCAN=true` 后才启用。公开仓库可直接只读检查；私有仓库需在服务端配置最小权限的只读 `GITHUB_TOKEN`。扫描不会执行仓库脚本，且会排除密钥/证书/签名文件，并脱敏常见凭据赋值。应用到当前工作流后，安全摘要会作为「项目理解」阶段的背景。无账号系统时，只应在可信用户环境启用。

## 测试与验证

```bash
npm test
npm run typecheck
npm run build
```

`npm test` 使用 Vitest + Testing Library，覆盖四阶段确认/自动保存、GitHub 测试标签到项目理解阶段的交接，以及本地/远程扫描的安全边界。完整手工步骤见 [`docs/TEST_CASES.md`](docs/TEST_CASES.md)，使用说明见 [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md)。

## 当前版本边界

这是阶段性原型：工作流数据保存在当前浏览器，不包含账号、数据库、跨设备同步、Figma 授权、后台任务队列或自动代码执行。GitHub 仓库目前只做只读扫描；私有仓库需要在服务端配置只读 `GITHUB_TOKEN`。后续可以加入持久化数据库、团队账号、Figma 接入，再实现隔离的代码分析/测试执行环境。
