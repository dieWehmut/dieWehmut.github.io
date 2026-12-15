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
  <img src="https://img.shields.io/badge/PRODUCTION-DEMO-F9D553?style=flat-square&logo=google-chrome&logoColor=white&labelColor=555555" alt="Production Demo">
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

[简体中文](../README.md) | [繁體中文](README.zh-TW.md) | English | [日本語](README.ja.md)

</div>

---

`Vorlage` is a personal website template built with `Vue 3 + Vite + TypeScript + Element Plus`, with a built-in **Sandkasten code sandbox** and binary infrastructure reachability dashboard. It works for blogs, notes, project showcases, friend links, and ops-style dashboards.

## Demos

- Example repository: <https://github.com/dieWehmut/dieWehmut.github.io>
- Template demo: <https://diewehmut.github.io/Vorlage/>
- Production demo: <https://diewehmut.github.io/>

If the template demo does not open, check `Settings -> Pages -> Source` and set it to `GitHub Actions`. The deploy workflow automatically sets the Vite base path for project Pages repositories.

## Quick Start

```bash
git clone https://github.com/dieWehmut/Vorlage.git my-site
cd my-site
pnpm install
pnpm dev
```

Edit `src/data/site/config.ts` first, then replace the sample posts, notes, friends, and project data under `src/data`.

## Deployment

Push to `main`. The included GitHub Actions workflow builds and deploys the site to GitHub Pages.

Required GitHub setting:

1. Open `Settings -> Pages`
2. Set `Source` to `GitHub Actions`
3. For project repositories, use `https://YOUR_USERNAME.github.io/YOUR_REPO/`

## Code runner

The template runs code through a Sandkasten HTTP API:

```env
VITE_CODE_RUNNER_API_URL=https://your-sandkasten-api.example.com
```

The URL is public and empty by default. Use your own HTTPS endpoint, with no credentials in the URL. The browser sends no API token or cookies. Allow your site origin and the `Content-Type` header in CORS, and expose `Retry-After` for HTTP 429 responses.

## Infra status probing

Infra probes follow redirects. A final upstream HTTP status of `2xx`, `401`, `403`, or `429` shows as `Online`. A definite failure response, such as `404` or `5xx`, shows as `Offline`. CORS, DNS, TLS, and timeouts may prevent a probe from reaching a verdict.

For production endpoints that do not expose browser-readable CORS headers, configure a public probe proxy in the Pages workflow:

```yaml
VITE_INFRA_PROBE_URL: ${{ vars.VITE_INFRA_PROBE_URL || secrets.API_PROXY_BASE }}
```

The proxy must expose `GET /api/ping?url=<encoded-target>`. For a definite result, it responds with HTTP `200` and `{ "online": true }` or `{ "online": false }`. If the proxy cannot reach a verdict, an error response or a response without a boolean verdict lets the browser try a direct probe. The proxy must allow credential-free CORS from the deployed site and enforce an upstream hostname allowlist to prevent an SSRF/open-proxy service. `VITE_INFRA_PROBE_URL` is embedded in public browser JavaScript and must not contain credentials.

During the Pages build, GitHub Actions probes URLs from `src/data/site/infra.ts` to generate `public/infra-status.json`. The browser reads this same-origin snapshot first. The workflow is scheduled every 15 minutes. Run `pnpm infra:status:sync` to refresh the local snapshot manually.

An `Online` result from a snapshot generated within 45 minutes can be shown immediately. The page rechecks stale, missing, and `Offline` results. If a live probe cannot reach a verdict, the page uses a recorded HTTP result from the last 45 minutes. Older results appear as `Last online` or `Last offline` with the snapshot age. Without a prior result, the page shows `Unavailable`. The first check shows `Checking`, and an entry without a URL shows `Local`.

## Commands

```bash
pnpm dev
pnpm typecheck
pnpm build
pnpm preview
```

## License

MIT
