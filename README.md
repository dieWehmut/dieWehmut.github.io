# diesw-nexus

<p align="center">
  <img src="https://count.getloli.com/get/@dieWehmut.github.io?theme=rule34" alt="Visitors">
</p>

<div align="center">

<a href="https://diewehmut.github.io/" target="_blank">
  <img src="https://img.shields.io/badge/LIVE-SITE-F9D553?style=flat-square&logo=google-chrome&logoColor=white&labelColor=555555" alt="Live Site">
</a>
<a href="https://github.com/dieWehmut/Vorlage" target="_blank">
  <img src="https://img.shields.io/badge/TEMPLATE-Vorlage-1FC41F?style=flat-square&logo=github&logoColor=white&labelColor=555555" alt="Template">
</a>
<a href="https://github.com/dieWehmut/sandkasten" target="_blank">
  <img src="https://img.shields.io/badge/BACKEND-Sandkasten-blue?style=flat-square&logo=serverless&logoColor=white&labelColor=555555" alt="Sandkasten">
</a>

</div>

---

## 关于本站

这是 **dieWehmut** 的个人站点源码仓库，在线地址：<https://diewehmut.github.io/>。

站点基于 `Vue 3 + Vite + TypeScript + Element Plus` 构建，内容以 Markdown 撰写、GitHub Actions 自动部署到 GitHub Pages。从本仓库自动提取并维护的模板仓库可供快速搭建同类站点：

- 模板仓库：<https://github.com/dieWehmut/Vorlage>
- 模板 Demo：<https://diewehmut.github.io/Vorlage/>

## 功能特性

- 深色 / 浅色主题切换
- 动态背景效果
- Markdown 文章与笔记，支持 KaTeX 数学公式
- 归档、标签、搜索
- 友链页面
- 项目展示页（App / 游戏 / 网页 / 工具），可按类别开关
- 基础设施状态页，可开关
- Giscus 评论，可选
- 多语言界面（zh-CN / zh-TW / en / ja）
- 响应式移动端布局
- 在线代码运行（58 种语言 / 运行时）
- GitHub Pages 自动部署

## 技术栈

| 类别 | 技术 |
|------|------|
| 框架 | Vue 3 (Composition API) |
| 构建 | Vite 7 |
| 语言 | TypeScript |
| UI 组件 | Element Plus |
| 样式 | SCSS |
| 内容 | Markdown + frontmatter |
| 代码运行 | [Sandkasten](https://github.com/dieWehmut/sandkasten)（可用语言以服务端为准） |
| 部署 | GitHub Actions → GitHub Pages |

## 开发

```bash
pnpm install
pnpm dev
pnpm typecheck
pnpm build
```

默认本地开发地址：<http://localhost:5173>

## 代码运行

开启 `codeRunner: true` 的文章可在代码块中运行示例。点击运行时，浏览器会把当前源码、标准输入与附属文件提交给 [Sandkasten](https://code.diesw.tech)。请勿在示例中填写密钥或隐私数据。服务端决定可以使用的语言。

生产站默认连接 `https://code.diesw.tech`，仅该地址允许直接运行。评论登录、其他运行服务的 Giscus 登录流程与文章开关保持独立。前端请求不携带令牌和 Cookie。仓库变量 `VITE_CODE_RUNNER_API_URL` 可覆盖地址，它会公开，不能包含任何凭证。

本地开发默认连接 `http://127.0.0.1:8080`。先启动本地 Sandkasten，再运行下列命令。

```bash
pnpm dev
```

前端以 JSON 提交 `POST /v1/{language}/run`，设置 `wait: false`，通过 `GET /v1/jobs/{jobId}` 查看进度和结果。任务取消时页面显示已取消。遇到 HTTP 429 时，页面按 `Retry-After` 暂停提交和查询，无法读取时默认等待 5 秒。页面不会自动重交任务。

请为 `https://diewehmut.github.io` 允许跨域 JSON 请求，支持 `OPTIONS` 预检、`POST`、`GET` 和 `Content-Type` 请求头。错误响应也需返回跨域许可，并通过 `Access-Control-Expose-Headers: Retry-After` 公开冷却时间。

运行 `pnpm test:code-runner` 可离线检查请求、跨域许可、任务进度和限频提示。联调时，`runner:smoke` 按本站来源发起 Go 和 Python 请求，默认访问本机服务。下列命令显式指定线上服务。可用 `SANDKASTEN_SMOKE_ORIGIN` 覆盖测试来源。

```bash
VITE_CODE_RUNNER_API_URL=https://code.diesw.tech pnpm runner:smoke
```

## 内容位置

| 内容 | 位置 | 格式 |
|------|------|------|
| 站点配置 | `src/data/site/config.ts` | TypeScript |
| About 页面 | `src/data/site/about.md` | Markdown |
| 友链 | `src/data/site/friends.ts` | TypeScript 数组 |
| 项目 | `src/data/site/app.ts`、`game.ts`、`page.ts`、`tool.ts` | TypeScript |
| 基础设施 | `src/data/site/infra.ts` | TypeScript 数组 |
| 文章 | `src/data/docs/posts/*.md` | Markdown + frontmatter |
| 笔记 | `src/data/docs/notes/*.md` | Markdown + frontmatter |

模板相关说明请看模板仓库：<https://github.com/dieWehmut/Vorlage>

## Infra 页面探测

Infra 探测会跟随重定向。上游最终 HTTP 状态为 `2xx`、`401`、`403` 或 `429` 时显示 `Online`，收到 `404` 或 `5xx` 等明确的失败响应时显示 `Offline`。CORS、DNS、TLS 或超时可能导致本轮探测无法判定。

生产环境如果目标服务没有允许 GitHub Pages 来源的 CORS 响应，请配置公开的探测代理：

```yaml
VITE_INFRA_PROBE_URL: ${{ vars.VITE_INFRA_PROBE_URL || secrets.API_PROXY_BASE }}
```

代理需要提供 `GET /api/ping?url=<encoded-target>`。上游有明确结果时，代理以 HTTP `200` 返回 `{ "online": true }` 或 `{ "online": false }`。探测无法得出结果时，代理可返回错误状态或省略布尔结果，浏览器会尝试直连。代理必须允许部署站点的无凭据跨域请求，并限制上游主机白名单，避免变成 SSRF/open proxy。`VITE_INFRA_PROBE_URL` 会被嵌入公开的前端构建产物，不能放置密钥。

Pages 构建从 `src/data/site/infra.ts` 中读取 URL，在 GitHub Actions 上探测并生成 `public/infra-status.json`。浏览器优先读取同源快照。工作流配置为每 15 分钟触发一次，手动运行 `pnpm infra:status:sync` 可在本地刷新快照。

生成时间在 45 分钟以内的 `Online` 快照结果可直接用于首屏。较旧、缺失或显示 `Offline` 的结果会重新探测。实时探测未能确认时，页面使用最近 45 分钟内有明确 HTTP 结果的快照。更旧的记录显示为 `Last online` 或 `Last offline` 并标注快照时间，无记录时显示 `Unavailable`。首次检测中显示 `Checking`，没有配置 URL 的条目显示 `Local`。
