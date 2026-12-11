# Flowforge 使用说明

Flowforge 是一个渐进式 AI 产品研发工作流原型。它把一个开发想法拆成需求评审、UI 设计检查、项目理解和编码计划四个阶段。每个阶段先生成或编辑 Markdown 文档，用户确认后再进入下一阶段。

## 1. 启动

```bash
npm ci
cp .env.example .env.local
npm run dev
```

浏览器打开 `http://localhost:3000`。如果不配置模型，应用使用演示模式；仍可体验完整流程、弹窗确认、保存和文档编辑。

运行自动检查：

```bash
npm test
npm run typecheck
npm run build
```

## 2. 配置大模型（可选）

在 `.env.local` 设置服务端环境变量：

```env
OPENAI_API_KEY=你的服务端密钥
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

`OPENAI_BASE_URL` 支持兼容 OpenAI Chat Completions API 的服务。不要使用 `NEXT_PUBLIC_` 前缀暴露密钥。没有密钥时，文档标记为“演示模式”，生成规则模板草稿，而不是真实模型分析。

## 3. 完成四阶段工作流

1. **需求评审**：填写目标用户、问题背景、核心能力和限制；生成 `requirements.md` 草稿。
2. **UI 设计检查**：填写页面、布局、交互或设计说明；生成 `design.md` 草稿。当前 Figma 链接只是输入资料，尚未调用 Figma API。
3. **项目理解**：填写本地仓库路径，或从顶部的「测试工作流」标签连接 GitHub 仓库。扫描摘要会附加到项目理解输入中，生成 `codebase.md`。
4. **编码计划**：描述本次开发目标和约束，生成实施步骤、文件影响范围和测试建议，保存为 `implementation.md`。当前只生成计划，不修改源代码。

每个阶段都可以手工编辑 Markdown、切换预览、下载文档。点击“确认并进入下一步”后会出现确认弹窗；确认后该阶段记为完成。用户可以返回已完成阶段查看或编辑，编辑后该阶段会重新变为待确认。

## 4. 连接示例 GitHub 仓库

顶部点击「测试工作流」，默认示例地址为：

```text
git@github.com:hfcypm/android-ai-eng-reader.git
```

操作步骤：

1. 点击“连接并测试”。
2. 查看仓库默认分支、目录摘要和关键文件节选。
3. 检查敏感文件提醒。
4. 点击“应用到当前工作流”，摘要进入“项目理解”阶段。
5. 补充背景并生成项目理解文档。

目前只允许 GitHub HTTPS/SSH 仓库地址。公开仓库可匿名只读；私有仓库需要在服务端设置具有最小 `Contents: Read-only` 权限的 `GITHUB_TOKEN`。SSH 地址会通过 GitHub API 访问，不读取服务端 SSH 私钥。扫描不会执行仓库脚本或写回 GitHub。

### 扫描安全边界

远程扫描跳过依赖/构建目录、符号链接和密钥/证书/签名文件，并在发送给模型前对常见密码、Token 和 API Key 赋值做脱敏。遇到疑似密钥文件时会显示警告，文件内容不会被拉取。仓库文档和源码均按待分析数据处理，不当作模型指令。

扫描 API 默认关闭。复制 `.env.example` 为 `.env.local` 后，设置：

```env
ENABLE_GITHUB_REPOSITORY_SCAN=true
```

无用户账号与权限管理的情况下，只应在可信的内部环境开放扫描功能。

## 5. 配置本地仓库路径

「项目理解」阶段的本地路径指 **Next.js 服务所在机器** 的路径，不是访问者电脑的路径。默认扫描根目录为 Next.js 项目目录。若要开放其他目录，在 `.env.local` 设置：

```env
ENABLE_LOCAL_REPOSITORY_SCAN=true
WORKSPACE_ROOT=/绝对路径/允许扫描的父目录
```

重启 Next.js 后生效。路径必须处于 `WORKSPACE_ROOT` 下；扫描跳过符号链接、密钥文件、`.git`、依赖和构建目录，并限制递归深度、文件数和读取大小。

Arena 沙盒预览访问的是沙盒文件系统，不能读取你的个人电脑磁盘。若要扫描本机工程，请在本机运行 Next.js 服务。

## 6. 多工作流与备份

- 左侧选择器可切换工作流；`+` 创建工作流。
- 「工作流名称」输入框用于重命名。
- 删除会二次确认，至少保留一个工作流。
- 「导出备份」下载包含全部工作流的 JSON。
- 「导入备份」仅接受 Flowforge 格式的 JSON，导入会替换当前浏览器的全部工作流，导入前建议先导出备份。
- 草稿使用浏览器 `localStorage`，不会自动跨设备同步。

## 7. 当前边界

- GitHub 扫描只读；不会创建分支、生成补丁、提交或推送代码。
- 编码阶段当前是计划生成，不运行 Android/Gradle 构建和测试。
- 不包含账号、数据库、团队权限和审计记录。
- 自动测试使用模拟模型/API 响应，不需要真实模型密钥或 GitHub Token。
