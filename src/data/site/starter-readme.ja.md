<h1 align="center">Vorlage</h1>

<p align="center">
  <img src="https://count.getloli.com/get/@Vorlage?theme=rule34" alt="Visitors">
</p>

<div align="center">

<div>
<a href="https://diewehmut.github.io/Vorlage/" target="_blank">
  <img src="https://img.shields.io/badge/TEMPLATE-DEMO-1FC41F?style=flat-square&logo=githubpages&logoColor=white&labelColor=555555" alt="Template Demo">
</a>
<a href="https://diewehmut.github.io/" target="_blank">
  <img src="https://img.shields.io/badge/PRODUCT-DEMO-F9D553?style=flat-square&logo=google-chrome&logoColor=white&labelColor=555555" alt="Product Demo">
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

[简体中文](../README.md) | [繁體中文](README.zh-TW.md) | [English](README.en.md) | 日本語

</div>

---

`Vorlage` は `Vue 3 + Vite + TypeScript + Element Plus` で作られた個人サイト用テンプレートで、**Sandkasten コードサンドボックス** と二値のインフラ到達性ダッシュボードが組み込まれています。ブログ、ノート、プロジェクト紹介、リンク集、運用ダッシュボード付きの静的プロフィールページに向いています。

## デモ

- サンプルリポジトリ：<https://github.com/dieWehmut/dieWehmut.github.io>
- テンプレートデモ：<https://diewehmut.github.io/Vorlage/>
- 完成例：<https://diewehmut.github.io/>

テンプレートデモが開けない場合は、リポジトリの `Settings -> Pages -> Source` を `GitHub Actions` に設定してください。デプロイ workflow は GitHub Pages のサブパスに合わせて Vite の `base` を自動設定します。

## クイックスタート

```bash
git clone https://github.com/dieWehmut/Vorlage.git my-site
cd my-site
pnpm install
pnpm dev
```

まず `src/data/site/config.ts` を編集し、その後 `src/data` 配下のサンプル記事、ノート、リンク、プロジェクトデータを置き換えてください。

## デプロイ

`main` に push すると、同梱の GitHub Actions が自動でビルドし、GitHub Pages にデプロイします。

確認事項：

1. `Settings -> Pages` を開く
2. `Source` を `GitHub Actions` に設定する
3. project Pages の場合、URL は `https://YOUR_USERNAME.github.io/YOUR_REPO/` になります

## コード実行

テンプレートは Sandkasten HTTP API でコードを実行します。

```env
VITE_CODE_RUNNER_API_URL=https://your-sandkasten-api.example.com
```

初期状態では URL は空です。公開される設定のため、認証情報を含まない独自の HTTPS URL を指定してください。ブラウザは API トークンや Cookie を送りません。CORS でサイトのオリジンと `Content-Type` を許可し、HTTP 429 のときは `Retry-After` を公開してください。

## コマンド

```bash
pnpm dev
pnpm typecheck
pnpm build
pnpm preview
```

## Infra 状態の確認

Infra の確認ではリダイレクトをたどります。上流の最終 HTTP ステータスが `2xx`、`401`、`403`、`429` の場合は `Online`、`404` や `5xx` などの明確なエラー応答の場合は `Offline` と表示します。CORS、DNS、TLS、タイムアウトなどで判定できない場合があります。

本番サービスがブラウザーから読める CORS ヘッダーを返さない場合は、Pages ワークフローに公開プローブプロキシを設定してください。

```yaml
VITE_INFRA_PROBE_URL: ${{ vars.VITE_INFRA_PROBE_URL || secrets.API_PROXY_BASE }}
```

プロキシは `GET /api/ping?url=<encoded-target>` を提供します。判定が確定した場合は、HTTP `200` と `{ "online": true }` または `{ "online": false }` を返します。判定できず、エラー応答を返すか真偽値を省略した場合は、ブラウザーが直接確認を試みます。デプロイ先からの認証なし CORS を許可し、SSRF/open proxy にならないよう上流ホストの許可リストを適用してください。`VITE_INFRA_PROBE_URL` は公開ブラウザー JavaScript に埋め込まれるため、認証情報を含めてはいけません。

Pages のビルドでは、GitHub Actions が `src/data/site/infra.ts` の URL を確認し、`public/infra-status.json` を生成します。ブラウザーは同一オリジンのスナップショットを先に読み込みます。ワークフローは 15 分ごとに実行するよう設定されています。ローカルのスナップショットは `pnpm infra:status:sync` で手動更新できます。

生成から 45 分以内のスナップショットの `Online` はすぐに表示できます。古い結果、結果がない項目、`Offline` の項目は再確認します。再確認で判定できない場合は、直近 45 分間に記録された HTTP の結果を使用します。それより古い結果は経過時間とともに `Last online` または `Last offline` と表示します。過去の結果がない場合は `Unavailable` と表示します。初回の確認中は `Checking`、URL が未設定の項目は `Local` と表示します。

## License

MIT
