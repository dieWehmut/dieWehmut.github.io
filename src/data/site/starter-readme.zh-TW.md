<h1 align="center">Vorlage</h1>

<p align="center">
  <img src="https://count.getloli.com/get/@Vorlage?theme=rule34" alt="Visitors">
</p>

<div align="center">

<div>
<a href="https://diewehmut.github.io/Vorlage/" target="_blank">
  <img src="https://img.shields.io/badge/%E6%A8%A1%E6%9D%BF-DEMO-1FC41F?style=flat-square&logo=githubpages&logoColor=white&labelColor=555555" alt="模板 Demo">
</a>
<a href="https://diewehmut.github.io/" target="_blank">
  <img src="https://img.shields.io/badge/%E6%88%90%E5%93%81-DEMO-F9D553?style=flat-square&logo=google-chrome&logoColor=white&labelColor=555555" alt="成品 Demo">
</a>
</div>

<div>
<a href="https://vuejs.org/" target="_blank">
  <img src="https://img.shields.io/badge/VUE-3-42B883?style=flat-square&logo=vuedotjs&logoColor=white&labelColor=555555" alt="Vue 3">
</a>
<a href="https://vite.dev/" target="_blank">
  <img src="https://img.shields.io/badge/VITE-7-646CFF?style=flat-square&logo=vite&logoColor=white&labelColor=555555" alt="Vite">
</a>
<a href="https://github.com/dieWehmut/Vorlage/blob/main/LICENSE">
  <img src="https://img.shields.io/badge/LICENSE-MIT-green?style=flat-square&logo=github&logoColor=white&labelColor=555555" alt="License">
</a>
</div>

</div>

<div align="center">

[简体中文](../README.md) | 繁體中文 | [English](README.en.md) | [日本語](README.ja.md)

</div>

---

`Vorlage` 是一個基於 `Vue 3 + Vite + TypeScript + Element Plus` 的個人網站模板，整合了 **Sandkasten 線上程式碼沙箱** 與二值基礎設施連線狀態面板，適合建立部落格、筆記、專案展示、友鏈頁與帶運維儀表板的靜態個人頁。

## 示例

- 範例倉庫：<https://github.com/dieWehmut/dieWehmut.github.io>
- 模板示例：<https://diewehmut.github.io/Vorlage/>
- 成品示例：<https://diewehmut.github.io/>

如果模板示例無法開啟，請確認倉庫 `Settings -> Pages -> Source` 已設定為 `GitHub Actions`。部署工作流程會自動為 GitHub Pages 子路徑設定 Vite `base`。

## 快速開始

```bash
git clone https://github.com/dieWehmut/Vorlage.git my-site
cd my-site
pnpm install
pnpm dev
```

請先編輯 `src/data/site/config.ts`，再替換 `src/data` 下的範例文章、筆記、友鏈與專案資料。

## 部署

推送到 `main` 後，內建 GitHub Actions 會自動建置並部署到 GitHub Pages。

需要確認：

1. 進入 `Settings -> Pages`
2. `Source` 選擇 `GitHub Actions`
3. 如果不是 `YOUR_USERNAME.github.io` 倉庫，網址會是 `https://YOUR_USERNAME.github.io/YOUR_REPO/`

## 程式碼執行

模板統一透過 Sandkasten HTTP API 執行程式碼：

```env
VITE_CODE_RUNNER_API_URL=https://your-sandkasten-api.example.com
```

此公開設定預設為空白，請使用自己的 HTTPS 網址，勿在網址中夾帶憑證。瀏覽器不會傳送 API 權杖或 Cookie。請透過 CORS 允許網站來源與 `Content-Type`，並在 HTTP 429 回應中公開 `Retry-After`。

## Infra 狀態探測

Infra 探測會跟隨重新導向。上游最終 HTTP 狀態為 `2xx`、`401`、`403` 或 `429` 時顯示 `Online`，收到 `404` 或 `5xx` 等明確的失敗回應時顯示 `Offline`。CORS、DNS、TLS 或逾時可能導致本次探測無法判定。

若生產服務沒有提供瀏覽器可讀的 CORS 標頭，請在 Pages 工作流程中設定公開探測代理：

```yaml
VITE_INFRA_PROBE_URL: ${{ vars.VITE_INFRA_PROBE_URL || secrets.API_PROXY_BASE }}
```

代理必須提供 `GET /api/ping?url=<encoded-target>`。判定結果明確時，代理以 HTTP `200` 回傳 `{ "online": true }` 或 `{ "online": false }`。無法判定時，代理可回傳錯誤狀態或省略布林結果，瀏覽器會嘗試直接探測。代理必須允許部署網站的無憑證 CORS，並限制上游主機白名單，避免成為 SSRF/open proxy。`VITE_INFRA_PROBE_URL` 會嵌入公開的瀏覽器 JavaScript，不可放入憑證。

Pages 建置在 GitHub Actions 中探測 `src/data/site/infra.ts` 裡的 URL，產生 `public/infra-status.json`。瀏覽器優先讀取同源快照。工作流程設定為每 15 分鐘觸發一次，可執行 `pnpm infra:status:sync` 手動更新本機的快照。

產生時間在 45 分鐘內的 `Online` 快照結果可直接用於首屏。較舊、缺少結果或顯示 `Offline` 的項目會重新探測。無法確認即時狀態時，頁面會使用最近 45 分鐘內具備明確 HTTP 結果的快照。更舊的紀錄會顯示為 `Last online` 或 `Last offline` 並標示快照時間，沒有紀錄時顯示 `Unavailable`。首次檢測中會顯示 `Checking`，沒有設定 URL 的項目顯示 `Local`。

## 常用命令

```bash
pnpm dev
pnpm typecheck
pnpm build
pnpm preview
```

## 授權

MIT
