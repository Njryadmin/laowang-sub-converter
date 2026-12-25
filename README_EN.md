# 🚀 LaoWang Sub Converter

A self-hosted platform to **convert · merge · health-check · distribute** proxy subscriptions: a Vue console, a Node.js API, persistent short links, and production Docker images for `linux/amd64` and `linux/arm64`.

[![Docker Build and Publish](https://github.com/Njryadmin/laowang-sub-converter/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/Njryadmin/laowang-sub-converter/actions/workflows/docker-publish.yml)
[![GitHub Container Registry](https://img.shields.io/badge/GHCR-latest-2496ED?logo=docker&logoColor=white)](https://github.com/Njryadmin/laowang-sub-converter/pkgs/container/laowang-sub-converter)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.19-339933?logo=node.js&logoColor=white)](package.json)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> 🍴 **This repository is a fork of [tony-wang1990/laowang-sub-converter](https://github.com/tony-wang1990/laowang-sub-converter)**. It keeps every upstream feature and adds the `personal` rule preset plus mountable custom rule presets — see [What this fork adds](#fork-additions) and [Custom rule presets](#custom-presets).
> 🌐 Upstream live demo: [https://sub.199060.xyz](https://sub.199060.xyz) — the original project's demo; this fork does not host its own.
> 🇨🇳 [中文文档](README.md)

## 🖼️ Screenshots

![Demo: paste a subscription URL → pick Clash → generate an importable config](docs/images/demo.gif)

> Recorded with a local sample subscription (fake `demo.example.com` nodes): the core flow in about 10 seconds.

![LaoWang Sub Converter overview](docs/screenshots/production-home.png)

<details>
<summary>More screenshots (conversion / merging / short links)</summary>

### Subscription conversion

![Subscription conversion](docs/screenshots/production-converter.png)

### Subscription merging

![Subscription merging](docs/screenshots/production-merge.png)

### Short link management

![Short link management](docs/screenshots/production-shortlink.png)

</details>

## ✨ Features

**12 input protocols · 21 target clients · 1 built-in rule preset** (`personal`, generated from [Njryadmin/personal-rules](https://github.com/Njryadmin/personal-rules), plus mountable custom presets); conversion, merging, node checks and short links in one service, with SSRF protection, global rate limiting, optional `ADMIN_TOKEN` auth and a non-root read-only container.

- 🔄 **Subscription conversion**: paste a subscription URL and get YAML, JSON, CONF or share links.
- 🧬 **Subscription merging**: pull up to 20 subscriptions in one batch, with exact dedupe, sorting, keyword filtering, renaming and region flags.
- 🧳 **Client compatibility filtering**: nodes are emitted only in formats the target client actually supports; if no node is compatible the API returns a clear error instead of an empty config.
- 🩺 **Node health check**: test TCP reachability and latency from the server and export the online nodes.
- 🌍 **Dual-region node probe**: the server fetches live latency from two probe endpoints in parallel — Phoenix (North America) and Zurich (Europe) — and the frontend calls the same-origin `/api/nodeprobe`, so browsers never hit the HTTP probe endpoints directly (no mixed-content warning). Probe targets are fixed by the two endpoints' allowlists; user-supplied targets are not accepted.
- 🔗 **Short links**: turn long subscription URLs into fixed short codes, with click counts, listing and deletion.
- 📱 **QR code import**: conversion results can be rendered as a subscription QR code; share-link formats can generate QR codes per node.
- 🧩 **Rule presets**: the only built-in template is `personal`, the full personal rule set generated from [Njryadmin/personal-rules](https://github.com/Njryadmin/personal-rules) (the five inline templates `basic` / `standard` / `developer` / `gaming` / `streaming` were removed); custom presets can be mounted through `rules.json`.
- 🔀 **sing-box rule templates**: the six targets `singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm` now support rule presets — the Clash-syntax `personal` preset is translated into sing-box `route.rules` + `route.rule_set` (remote binary `.srs` rule-sets).
- 🧾 **Explicit reporting**: nodes and rules that are skipped or degraded are no longer dropped silently. YAML and CONF carry the report in `#` comments in the file header; Base64 share links and sing-box JSON carry it in the `X-Laowang-Report` HTTP response header.
- 🐳 **Production deployment**: non-root container, read-only filesystem, health check, persistent data directory and multi-arch images.

<a id="fork-additions"></a>

## 🍴 What this fork adds

Compared with upstream [tony-wang1990/laowang-sub-converter](https://github.com/tony-wang1990/laowang-sub-converter), this fork adds custom rule preset support and reduces the built-in templates to a single `personal` preset:

- **One built-in preset left**: the five inline presets `basic` / `standard` / `developer` / `gaming` / `streaming` were removed; only `personal` remains. `/api/rules/presets` now returns `personal` plus the custom presets a user mounts through `${DATA_DIR}/rules.json`.

- **Personal rule preset `personal`**: generated from [Njryadmin/personal-rules](https://github.com/Njryadmin/personal-rules) (`config/policy.json` and `dist/mihomo/profile.yaml`) with **22 groups · 36 rule providers · 39 rules** (`server/presets/personal.json`; `rule-providers` point at that repo's `dist/rules/*.list` with raw + jsDelivr dual sources — `fakeip-filter` / `trackers` are four DNS-only rule-sets referenced by `dns.fake-ip-filter` — carrying the `DOMAIN,self.events.data.microsoft.com,DIRECT` exception near the top and ending with three `DST-PORT` non-standard-port rules).
  - **The mihomo family switches to the binary `.mrs`**: `fakeip-filter` / `trackers` / `networktest` / `microsoft` are pure-domain rule-sets, and personal-rules publishes a `.mrs` (domain behaviour) for each, so the converter emits them with `format: mrs`, `behavior: domain` and the matching `.mrs` URL. The download shrinks by 60%–72% (`fakeip-filter` 17.9 KB → 5.6 KB, `networktest` 55.0 KB → 15.6 KB) and the lookup becomes a trie hit instead of a classical rule scan — which matters most for `fakeip-filter`, because it is consulted on every DNS query.
  - **Mixed rule-sets use the split artefacts**: personal-rules splits the sets that mix IP / keyword / process rules into semantic parts under `dist/rules/parts/` — the domains (a `domain` behaviour MRS), the ranges (two `ipcidr` behaviour MRS files, one resolved before matching and one never resolved; the latter gets a `no-resolve` RULE-SET) and everything else (classical text). The converter gives every part the *same* target, so the routing result is identical to the unsplit classical set, while the rule-sets a client downloads shrink from 14.8 MB to 3.6 MB (-76%; `ads` 9.17 MB → 2.38 MB, `cn` 3.21 MB → 567 KB, `cnip` 517 KB → 119 KB — that is per source copy, and a client registers both the raw and the jsDelivr provider). Shadowrocket still reads `.list`, sing-box still reads `.srs`, and Stash / classic Clash keep the classical text. Measurements are in [docs/protocol-support.md](docs/protocol-support.md) chapter 7.
  - 🚀 `Select` (`includeAll`) gathers every subscription node for individual selection; 🚀 `Proxies` is the `MATCH` fallback and starts with `Select`; 🛰️ `Proxy` lists the same candidates without referencing `Proxies` (no loop).
  - The nine service groups 🤖 `AI` / 📲 `Telegram` / 🎥 `Streaming` / 💬 `Social` / 🎮 `Game` / 💳 `Payment` / 🔍 `Google` / 🪟 `Microsoft` / 🍎 `Apple` only list candidate groups and never expand nodes: `Proxies` → `Select` → six regional groups → three extra groups (🤖 `AI` ends with `DIRECT`; 🎮 `Game` / 🪟 `Microsoft` / 🍎 `Apple` start with `DIRECT`).
  - Six regional url-test groups 🇭🇰 `HongKong` / 🇹🇼 `Taiwan` / 🇯🇵 `Japan` / 🇸🇬 `Singapore` / 🇺🇸 `United States` / 🇰🇷 `Korea`, plus three extra url-test groups 🌐 `Other` / 🏠 `HomeBroadband` / 💰 `LowRate`; every url-test group shares the health check `http://www.gstatic.com/generate_204`, `interval: 300`, `tolerance: 150`. 🔌 `NonstandardPort` defaults to `DIRECT` and can be switched to `Proxies`.
  - `nodeFilter` drops airport info pseudo-nodes (官网 / 客服邮箱 / 剩余流量 / 套餐到期 …) before conversion; a `filter` group with no matching node is omitted together with every reference to it instead of falling back to every node.
- **Custom preset mounting**: drop a JSON preset file at `${DATA_DIR}/rules.json` (or the path in `RULES_FILE`) to add or override presets; changes apply on the next request with no image rebuild. `rules.example.json` in the repo root is a ready-to-edit example.
- **Extended group support**: groups accept `includeAll` (append every node) and `filter` (regex on node names, with the `(?i)` prefix supported; a filter group with no match is omitted and its references are pruned); presets may declare `nodeFilter` and `ruleProviders` (emitted as `rule-providers`).
- **Dynamic preset dropdowns**: the “分流规则模板” selectors on the converter and merge pages load from `/api/rules/presets`, and custom presets show their own names.
- **Regeneration script**: `node scripts/build-personal-preset.mjs ../personal-rules` regenerates the preset after personal-rules changes.
- **Centralised protocol capability model**: the nine family profiles live in `shared/protocols.js` (mihomo / clash / singbox / surge / surfboard / quantumultx / loon / shadowrocket / share); `shared/targets.js` derives each target's declared node types and rule-template capability flag (`full` / `inline` / `none`) from the family.
- **sing-box rule-template support**: the six targets `singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm` now support rule presets — a Clash-syntax preset is translated into sing-box `route.rules` + `route.rule_set` (remote binary `.srs` rule-sets), with one selector / urltest outbound per policy group.
- **Explicit conversion reports**: skipped nodes and degraded rules are no longer dropped silently. YAML and CONF carry the report in `#` comments in the file header; Base64 share links and sing-box JSON carry it in the `X-Laowang-Report` HTTP response header.
- **Dedicated GHCR image**: pushing `main` builds `ghcr.io/njryadmin/laowang-sub-converter:latest` (amd64 + arm64) via GitHub Actions.

## 🔌 Protocols and Clients

### Input protocols

| Type | Supported |
| --- | --- |
| Shadowsocks | SS, simple-obfs plugin |
| ShadowsocksR | SSR |
| V2Ray / Xray | VMess, VLESS, VLESS Reality, Trojan |
| QUIC / newer protocols | Hysteria, Hysteria2, TUIC, AnyTLS |
| Other proxies | Snell, HTTP, SOCKS5 |
| Structured configs | Clash / Mihomo YAML, sing-box JSON |

### Output targets

| Config family | Clients |
| --- | --- |
| YAML | Clash, Clash Meta, Mihomo, Stash, Clash Verge, Clash Nyanpasu, FlClash |
| sing-box JSON | sing-box, Hiddify, NekoBox, SFA, SFI, SFM |
| CONF / text | Surge, Surfboard, Loon, Quantumult X, Shadowrocket (a `.conf` profile when `rulePreset` is set) |
| Share links / Base64 | Shadowrocket (without `rulePreset`), V2RayN, V2RayNG, V2RayU |

Clients differ in what they support: the project keeps a unified compatibility matrix and uses per-client field formats for Mihomo, Stash, Surge, Surfboard, Quantumult X, Loon, Shadowrocket (CONF mode) and sing-box. The full "21 targets × protocols × families" matrix lives in [docs/protocol-support.md](docs/protocol-support.md).

### Rule templates and explicit reporting

- **Rule templates**: there is only one built-in template, `personal`. The mihomo family (`clashmeta` / `mihomo` / `stash` / `clashverge` / `clashnyanpasu` / `flclash`), the sing-box family (`singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm`) and `shadowrocket` — 13 targets in total — can use it directly; `clash` (classic Clash) only understands inline rules, so the preset's 32 `RULE-SET` rules and 1 logical rule are degraded away (the counts end up in the file header); `surge` / `surfboard` / `quantumultx` / `loon` / `v2rayn` / `v2rayng` / `v2rayu` have no rule-template support at all.
- **Explicit reporting**: nodes that are skipped and rules that are degraded are written into the result instead of being dropped silently — YAML and CONF carry them in `#` header comments (`# Skipped nodes:` / `# Degraded:`), Base64 share links and sing-box JSON in the `X-Laowang-Report` HTTP response header.

## 🚀 Quick Deploy

> ⚠️ **No Vercel one-click deploy**: this is a long-running Node.js service (conversion, merging, node checks and short-link persistence all need a backend and a writable data directory), which static / serverless hosting cannot provide (the old “Vercel one-click deploy” claim in the repository description is wrong — see [CHANGELOG](CHANGELOG.md)). Use Docker or the one-click script below.

**Requirements**: Linux (Ubuntu, Debian, Rocky Linux, AlmaLinux, CentOS, etc.) · `amd64` or `arm64` · one public TCP port (default `3000`) · root or `sudo`.

### One-click install

```bash
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash
```

The script installs or reuses Docker, pulls the production image, creates the persistent data directory and waits for the health check.

| Item | Default |
| --- | --- |
| Image | `ghcr.io/njryadmin/laowang-sub-converter:latest` |
| Install dir | `/opt/laowang-sub-converter` |
| Data dir | `/opt/laowang-sub-converter/data` |
| Host port | `3000` |
| Container user | `10001:10001` |

Open `http://SERVER_PUBLIC_IP:3000`; health check: `curl http://127.0.0.1:3000/healthz` (returns `{"status":"ok","timestamp":"..."}`).

### Custom port

```bash
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" |
  sudo env PORT=8080 bash
```

Open the same port in the cloud security group and the host firewall.

### Update / status / logs / uninstall

```bash
# Update (manual alternative: docker compose pull && docker compose up -d --force-recreate)
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash -s update

# Status / live logs / remove container (keeps short link data)
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash -s status
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash -s logs
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash -s uninstall
```

### Docker Compose

- **Pull the image (recommended)**: use the `docker-compose.yml` below (GHCR image + `./data` bind mount), then `mkdir -p data && sudo chown -R 10001:10001 data && sudo chmod 750 data && docker compose pull && docker compose up -d`.
- **Repository file**: the root `docker-compose.yml` builds locally (`build: .`) with the named volume `laowang-data`; run `docker compose up -d --build`, then check with `docker compose ps` and `curl http://127.0.0.1:3000/healthz`.

```yaml
services:
  laowang-sub-converter:
    image: ghcr.io/njryadmin/laowang-sub-converter:latest
    container_name: laowang-sub-converter
    environment:
      NODE_ENV: production
      PORT: 3000
      DATA_DIR: /app/data
      ALLOW_PRIVATE_SUBSCRIPTION_URLS: "0"
      PUBLIC_BASE_URL: "" # set to https://your-domain when using a domain, see "HTTPS and Reverse Proxy"
    ports:
      - "3000:3000"
    volumes:
      - ./data:/app/data
    restart: unless-stopped
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
```

### Docker CLI

```bash
sudo install -d -m 750 -o 10001 -g 10001 /opt/laowang-sub-converter/data

docker run -d \
  --name laowang-sub-converter \
  -p 3000:3000 \
  -e NODE_ENV=production \
  -e PORT=3000 \
  -e DATA_DIR=/app/data \
  -v /opt/laowang-sub-converter/data:/app/data \
  --read-only \
  --tmpfs /tmp \
  --security-opt no-new-privileges:true \
  --restart unless-stopped \
  ghcr.io/njryadmin/laowang-sub-converter:latest
```

### HTTPS and Reverse Proxy

Put Nginx Proxy Manager / Caddy / Nginx in front for a domain and HTTPS (NPM: Scheme `http`, Forward Port `3000`, enable Websockets if needed, request an SSL certificate and enable Force SSL). With a domain, set `PUBLIC_BASE_URL` so generated short links use the correct HTTPS address:

```bash
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" |
  sudo env PUBLIC_BASE_URL=https://sub.example.com bash
```

For an existing deployment, edit `environment.PUBLIC_BASE_URL` in `/opt/laowang-sub-converter/docker-compose.yml` and run `docker compose up -d --force-recreate`.

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port the service listens on inside the container |
| `DATA_DIR` | `/app/data` | Data directory for short links and custom rule presets |
| `RULES_FILE` | `${DATA_DIR}/rules.json` | Path to a custom rule preset JSON file, see [Custom rule presets](#custom-presets) |
| `PUBLIC_BASE_URL` | empty | Public base URL used when generating short links |
| `TRUST_PROXY` | `1` | Number of trusted reverse-proxy hops (Express setting) |
| `ALLOW_PRIVATE_SUBSCRIPTION_URLS` | `0` | Whether the backend may fetch localhost, private IPs and `.local` domains |
| `ADMIN_TOKEN` | empty (unset) | Short link admin token. When set, creating / listing / deleting short links requires it (the `X-Admin-Token` header or `?token=`); when unset, management stays unauthenticated and the startup log prints a warning — see [Security](#security) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Global rate-limit window in milliseconds |
| `RATE_LIMIT_MAX` | `300` | Requests allowed per IP per window; `0` disables the limiter (not recommended for public deployments) |

Private addresses are blocked by default to reduce SSRF risk on public deployments; enable `ALLOW_PRIVATE_SUBSCRIPTION_URLS=1` only for trusted intranet / personal deployments that really need to fetch intranet subscriptions.

### Data and Backup

- Short links: `/app/data/shortlinks.json`; custom rule presets: `/app/data/rules.json` (with the one-click script these live under `/opt/laowang-sub-converter/data/`).
- Backup: `sudo cp -a /opt/laowang-sub-converter/data "/opt/laowang-sub-converter/data-backup-$(date +%Y%m%d-%H%M%S)"`
- The data directory must not belong to `root:root` (the container uses UID/GID `10001:10001`). If short link storage errors appear: `sudo chown -R 10001:10001 /opt/laowang-sub-converter/data && sudo chmod 750 /opt/laowang-sub-converter/data`.

<a id="custom-presets"></a>

## 🧩 Custom Rule Presets

Targets that accept a rule preset: the YAML targets (`clash` / `clashmeta` / `mihomo` / `stash` / `clashverge` / `clashnyanpasu` / `flclash`), the sing-box targets (`singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm`) and `shadowrocket`. Pick one via the `rulePreset` parameter or the “分流规则模板” selector in the converter UI. Presets are merged in this order, later sources overriding earlier ones with the same id:

| Source | Location | Notes |
| --- | --- | --- |
| Bundled JSON presets | `server/presets/*.json` | `personal` only: the groups and rule order of personal-rules, using `rule-providers` + `RULE-SET`; needs a client that supports rule providers (the mihomo family / the sing-box family / Shadowrocket) |
| Custom JSON presets | `${DATA_DIR}/rules.json` (or the `RULES_FILE` path) | Add new presets or override existing ids; reloaded on the next request without restarting |

**Mount a custom preset (no image rebuild)**: `rules.example.json` is a ready-to-edit example — copy it into the data directory:

```bash
# bind-mounted ./data deployment
sudo cp rules.example.json ./data/rules.json
sudo chown 10001:10001 ./data/rules.json

# named volume deployment (bundled docker-compose.yml)
docker cp rules.example.json laowang-sub-converter:/app/data/rules.json
```

Or mount the file directly: `- ./rules.json:/app/data/rules.json:ro`.

```bash
curl "http://127.0.0.1:3000/api/convert?target=mihomo&url=<subscription>&rulePreset=my-rules" -o config.yaml
curl http://127.0.0.1:3000/api/rules/presets
```

### Preset format

```json
{
  "presets": {
    "my-rules": {
      "name": "My preset",
      "description": "Shown as a tooltip in the preset selector",
      "nodeFilter": "^(?!.*(官网|剩余流量|到期)).*$",
      "groups": [
        { "name": "🚀 节点选择", "type": "select", "includeAll": true },
        { "name": "🇭🇰 香港", "type": "url-test", "filter": "(?i)🇭🇰|香港|\\b(HK|Hong ?Kong)\\b", "url": "http://www.gstatic.com/generate_204", "interval": 300, "tolerance": 150 }
      ],
      "ruleProviders": {
        "cn": { "behavior": "classical", "format": "text", "interval": 86400, "url": "https://example.com/cn.list" }
      },
      "rules": ["RULE-SET,cn,DIRECT", "MATCH,🚀 节点选择"]
    }
  }
}
```

- `groups[].type`: `select`, `url-test`, `fallback`, `load-balance` or `relay`; `url-test` / `fallback` / `load-balance` groups automatically include every node.
- `groups[].includeAll`: when `true`, append all node names to the group's `proxies`.
- `groups[].filter`: keep only nodes whose name matches the regex (the `(?i)` prefix is supported); a group with no matching node is omitted, every reference to it is pruned from other groups' `proxies`, and rules pointing at it are dropped — no all-node fallback, no empty group, no dangling name.
- `nodeFilter` (optional): regex on node names (the `(?i)` prefix is supported) applied before conversion; non-matching nodes are dropped from `proxies` and from every group. Ignored if nothing survives the filter.
- `ruleProviders` (optional): emitted as `rule-providers` for `RULE-SET,<name>,<policy>` rules; only mihomo / Clash.Meta style clients understand these. The sing-box family translates them into remote `.srs` rule-sets under `route.rule_set`.
- `rules`: rule strings, in matching order.
- Preset ids (the keys of `presets`) may only contain letters, digits, `_` and `-`, must start with a letter or digit, and are limited to 32 characters; other ids are skipped.
- When a file loads, rules referencing unknown groups, policies or rule providers are dropped with a `[rules]` warning in the server log; a malformed or invalid file is ignored without affecting the built-in presets.

The `personal` preset is generated from `Njryadmin/personal-rules` (`config/policy.json` and `dist/mihomo/profile.yaml`) and lives in `server/presets/personal.json`. Regenerate it after personal-rules changes its policy; its `nodeFilter` mirrors the exclusion list of `proxy-providers.Subscribe.filter` in personal-rules `scripts/sync.ps1`:

```bash
node scripts/build-personal-preset.mjs ../personal-rules
```

It relies on `RULE-SET`, `AND,((NETWORK,udp),(DST-PORT,443)),REJECT` and three `DST-PORT` non-standard-port rules (`1-79` / `81-442` / `444-65535` → `🔌 NonstandardPort`), and applies to the mihomo-family targets (`clashmeta` / `mihomo` / `stash` / `clashverge` / `clashnyanpasu` / `flclash`), the six sing-box-family targets (`singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm`, translated into `route.rules` + `route.rule_set`) and `shadowrocket` (which swaps `RULE-SET` for the ruleset URLs and rewrites `NETWORK` to `PROTOCOL`); classic `clash` only understands inline rules, so the preset's 32 `RULE-SET` rules and 1 logical rule are dropped and the counts land in the `# Degraded:` header — see [docs/protocol-support.md](docs/protocol-support.md).

### Clash / Mihomo DNS and sniffer config

The five mihomo-family targets (`clashmeta` / `mihomo` / `clashverge` / `clashnyanpasu` / `flclash`) emit a `sniffer:` + `dns:` pair following the “route first, then resolve” pipeline from the community guide “Clash Meta DNS 分流” (linux.do topic 2013293), with the domain and rule-set lists aligned to the upstream `personal-rules` `dist/mihomo/profile.yaml`:

- `sniffer`: `enable: true`, `force-dns-mapping: true`, `parse-pure-ip: true`, `override-destination: false`, sniffing `HTTP` (80 / `8080-8880`), `TLS` (443 / 8443) and `QUIC` (443 / 8443). Under fake-ip + TUN the sniffer restores the real hostname so the preset's domain rule-sets can match. `override-destination` is `false` because mihomo's `RawSniffer.OverrideDest` is a plain bool, so an omitted key means `false` (the wiki text claiming a `true` default contradicts the source); the sniffed domain is still used for rule matching, it just does not rewrite the connection target. `skip-dst-address` skips the private ranges (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, `169.254.0.0/16`, `::1/128`, `fc00::/7`, `fe80::/10`) and the Telegram DC ranges, so sniffing cannot rewrite the destination of LAN services.
- `fake-ip`: `enhanced-mode: fake-ip`, `fake-ip-range: 198.18.0.1/16`, `fake-ip-filter-mode: blacklist`. The `personal` preset uses `rule-set:fakeip-filter`, `rule-set:trackers` plus `+.lan` / `+.local` / `+.in-addr.arpa` (backed by the four DNS-only providers `fakeip-filter` / `fakeip-filter-cdn` / `trackers` / `trackers-cdn`); other presets have no such rule-sets and fall back to the static list `*.lan` / `*.local` / `*.arpa` / `time.*.com` / `ntp.*.com` / `+.market.xiaomi.com` / `localhost.ptlogin2.qq.com` / `*.msftncsi.com` / `www.msftconnecttest.com`.
- `nameserver-policy` (the routing layer, derived from the preset's real rules): domains the preset sends to DIRECT or REJECT resolve through domestic DNS `223.5.5.5 / 119.29.29.29 / https://doh.pub/dns-query / https://dns.alidns.com/dns-query`; `+.lan` / `+.local` / `+.in-addr.arpa` are always present.
  - With `rule-providers` (the `personal` preset): every `RULE-SET,<name>,<DIRECT|REJECT>` becomes a `rule-set:<name>` key — in practice `private` / `ads` / `adult` / `networktest` / `cn` / `cnip` and their `-cdn` variants (12 keys); proxied rule-sets such as `ai` never enter the policy.
  - Custom inline presets (without `rule-providers`): `DOMAIN` / `DOMAIN-SUFFIX` rules pointed at `DIRECT` / `REJECT` — or at a group that resolves to nothing but `DIRECT` / `REJECT` — become `+.domain` keys, e.g. `+.cn` / `+.baidu.com` / `+.bilibili.com` / `+.qq.com` / `+.taobao.com`; a preset that only has the three local keys adds nothing.
- `nameserver`: `https://8.8.8.8/dns-query#RULES` / `https://1.1.1.1/dns-query#RULES` — everything else (i.e. proxied domains) is resolved over DoH carried through the proxy; `#RULES` dials the DNS server according to the routing rules without naming a specific group. Reasoning (not measured on a real proxy exit): under fake-ip the real resolution happens when the outbound connection is created and `#RULES` already sends the query through the same group as the traffic, so no per-service (`#<group>`) `nameserver-policy` entries are emitted. `prefer-h3: false`, `respect-rules: false`, `use-hosts: true`, `use-system-hosts: true` (all mihomo defaults; `false` would silently disable both the `hosts` block and the system hosts file). `fallback` and `fallback-filter` are not emitted: mihomo only parses `fallback-filter` when at least one fallback server exists (`config.parseDNS`), so an empty array is dead configuration.
- `hosts` (top level): pins the DoH endpoints used by `direct-nameserver` to their authoritative addresses — `dns.alidns.com` → `223.5.5.5` / `223.6.6.6`, `doh.pub` → `120.53.53.53` / `1.12.12.12` (no IPv6 addresses, `ipv6: false`). A hijacked DNS answer can therefore no longer redirect the encrypted DNS path to a collector.
- `direct-nameserver`: `223.5.5.5 / 119.29.29.29 / https://doh.pub/dns-query / https://dns.alidns.com/dns-query` with `direct-nameserver-follow-policy: true` — re-resolves the connections that really go DIRECT under fake-ip while still honouring the policy layer.
- `default-nameserver` / `proxy-server-nameserver`: `223.5.5.5 / 119.29.29.29`, used only to bootstrap node hostnames and DoH hostnames. `ipv6: false` follows the `personal-rules` profile rather than the guide's `ipv6: true`.
- `stash` and legacy `clash` cannot parse the mihomo-only keys, so they keep the conservative block: `fake-ip` + `nameserver: https://223.5.5.5/dns-query / https://1.12.12.12/dns-query` + `fallback: https://1.1.1.1/dns-query / https://8.8.8.8/dns-query` + `fallback-filter: geoip: true, geoip-code: CN, ipcidr: 240.0.0.0/4`; `stash` adds `proxy-server-nameserver`, classic `clash` does not, and neither emits `sniffer`.
- Generated YAML passes the mihomo `-t` config test (including the `personal` preset) and the DNS layering was verified against a real mihomo process: `www.google.com` / `github.com` / `www.baidu.com` return fake IPs (`198.18.0.x`), `www.cmbchina.com` (matched by `fakeip-filter`) resolves through the domestic DNS to a real CDN address (`58.33.159.53`), `test.local` returns NXDOMAIN, and the log shows no DNS error; `#RULES` is visible in the log as `[TCP] dial 🚀 Proxies (match Match/) mihomo --> 8.8.8.8:443`. **Per-domain DNS routing through a real proxy exit has not been verified on a real client or device yet**. When `nameserver-policy` / `fake-ip-filter` reference a classical rule-set, mihomo logs `X provider is Classical, only matching it contain domain rule` (only domain rules are used), which is expected.

### Shadowrocket CONF output

The `shadowrocket` target emits Base64 share links by default; as soon as `rulePreset` is set (any preset picked in the UI), it switches to a Surge-compatible `.conf` profile with `[General]`, `[Proxy]` (node lines), `[Proxy Group]` (policy group lines, omitted entirely when no group is switchable), `[Rule]` (rule lines) and `[URL Rewrite]`. The syntax follows publicly documented Shadowrocket config samples and field notes:

- `[General]` always carries `bypass-system = true`, `skip-proxy = …`, `tun-excluded-routes = …` (14 private and reserved ranges kept out of the TUN interface, which only handles TCP) and the DNS policy: `dns-server = https://doh.pub/dns-query,https://dns.alidns.com/dns-query,223.5.5.5,119.29.29.29` (domestic DoH first, plain-IP DNS as fallback), `fallback-dns-server = https://1.1.1.1/dns-query#proxy` (Cloudflare DoH through the proxy when none of the above answers), `dns-direct-system = false` (a failing direct lookup does not silently fall back to the system resolver), `dns-direct-fallback-proxy = true` (a failing direct lookup retries through the proxy), `ipv6 = false`, `prefer-ipv6 = false` and `private-ip-answer = true` (answers pointing at `192.168.*`-style private addresses count as legitimate instead of being treated as DNS hijacking and forced through the proxy). `direct-dns-server` / `proxy-dns-server` are no longer emitted since the field reference does not list them.
- Policy-group trimming (Shadowrocket only): Shadowrocket lists every policy group on a single phone screen, and `personal`'s ~20 groups share the same handful of candidates, so there is no way to tell which one to pick. Conversion first trims each `select` group to one or two choices following its original default:
  - the terminal policy group (`MATCH` / `FINAL` target: `personal`'s `🚀 Proxies`, or the terminal group of a custom preset) becomes `select,PROXY` — Shadowrocket's builtin `PROXY` follows the node selected on the app's home screen, so the user only picks a node there;
  - groups that used to default to a proxy (`🤖 AI`, `📲 Telegram`, `🎥 Streaming`, `💬 Social`, `💳 Payment`, `🔍 Google`, `🛰️ Proxy`, … — first candidate is a node or group) also become `select,PROXY`;
  - groups whose first candidate is `DIRECT` (`🪟 Microsoft`, `🍎 Apple`, `🎮 Game`, `🔌 NonstandardPort`) become `select,DIRECT,PROXY` — still direct by default, flippable to `PROXY`; `REJECT`-first groups become `select,REJECT`; a `DIRECT`-only group stays `select,DIRECT`;
  - only groups referenced by a rule are considered: `personal`'s `🚀 Select` (all-node pool), `🌐 Other` and the regional `url-test` groups disappear — shorter list and no unused health checks; a `url-test` group referenced directly by a rule is kept as-is (`url` / `interval` / `tolerance`).
- Shell-group removal (Shadowrocket only): after trimming, a `select` group left with **one** builtin policy (the `select,PROXY` / `select,DIRECT` / `select,REJECT` groups above) offers no choice at all, so it is dropped and every rule pointing at it is rewritten to that builtin (no rule is left dangling):
  - `personal`: `🚀 Proxies` / `🛰️ Proxy` / `🤖 AI` / `📲 Telegram` / `🎥 Streaming` / `💬 Social` / `💳 Payment` / `🔍 Google` are all gone, their rules carry `PROXY` directly and `FINAL,🚀 Proxies` becomes `FINAL,PROXY`; `[Proxy Group]` keeps only the four real switches `🎮 Game` / `🪟 Microsoft` / `🍎 Apple` / `🔌 NonstandardPort = select,DIRECT,PROXY`;
  - presets whose rules all point at a builtin (e.g. a custom template that only uses `DIRECT` / `REJECT`): `[Proxy Group]` is omitted entirely and the rules carry `PROXY` / `DIRECT` / `REJECT`, ending in `FINAL,PROXY`;
  - a custom preset group trimmed to a single builtin (for example a terminal group called `Proxy`) disappears the same way and its rules are rewritten to `PROXY`.
  - the names `DIRECT` / `REJECT` / `PROXY` are reserved: a node or group with the same name gets a ` #2` suffix, and rule references are renamed along with it.
  - Note: both the group-less config and `PROXY` following the home-screen node are inferred from the Shadowrocket manual and community profiles and are **not verified on an iOS device yet**.
- `MATCH,<policy>` becomes `FINAL,<policy>`; `RULE-SET,<provider>,<policy>` becomes `RULE-SET,<provider url>,<policy>`. Each `personal` rule-set ships two providers — raw.githubusercontent.com and jsDelivr — and the Shadowrocket output keeps only the jsDelivr mirror (raw rules are rewritten to the jsDelivr provider and deduplicated, since GitHub raw is unreachable from mainland China); a custom provider without a mirror is emitted as-is. The `DOMAIN,self.events.data.microsoft.com,DIRECT` rule near the top of `personal` is emitted before the `ai`-style `RULE-SET` lines so it matches first.
- `GEOIP,LAN,<policy>` expands into seven private-range `IP-CIDR,<cidr>,<policy>,no-resolve` rules; `NETWORK,udp|tcp` inside logical rules becomes `PROTOCOL,UDP|TCP`; other rule types keep their order.
- Group types `select` / `url-test` / `fallback` / `load-balance` are written as-is (`relay` falls back to `select`); every emitted `select` group still has at least two choices (`DIRECT,PROXY`) because single-builtin shells were removed as described above, while `url-test`-style auto groups keep their node members and carry `url` / `interval` / `tolerance`.
- Nodes without a Shadowrocket local node syntax (`SSR`, `VLESS Reality`, gRPC transports, TUIC v4 without uuid/password) are skipped and counted in the `# Skipped nodes:` header comment; unknown rule types are skipped and counted in `# Dropped rules:`. Keep using the default Base64 share links for such subscriptions.
- `[URL Rewrite]` always emits the two 302 redirects from the reference template: `^https?://(www.)?g.cn https://www.google.com 302` and `^https?://(www.)?google.cn https://www.google.com 302`, bouncing the retired `g.cn` / `google.cn` hosts to `www.google.com` so those requests keep following the Google routing rules.

## 🔌 API

### Subscription conversion

```bash
curl "http://127.0.0.1:3000/api/convert?target=clashmeta&url=https%3A%2F%2Fexample.com%2Fsub" -o config.yaml
```

| Parameter | Description |
| --- | --- |
| `target` | Target client, e.g. `clashmeta`, `mihomo`, `singbox`, `surge`, `v2rayn` |
| `url` | URL-encoded subscription address |
| `emoji` | Add region flags, `1` or `0` (recognises common Chinese/English country names and codes, keeps existing flags, and replaces `🌐` placeholders with the matching flag) |
| `udp` | Enable UDP, `1` or `0` |
| `scert` | Skip certificate verification, `1` or `0` |
| `sort` | Sort by node name, `1` or `0` |
| `include` | Keep only nodes matching keywords, separated by `\|` |
| `exclude` | Exclude nodes matching keywords, separated by `\|` |
| `rename` | Rename rule, e.g. `old name->new name` |
| `rulePreset` | The only built-in template is `personal`, or a custom preset id. Applies to the YAML targets, the sing-box targets and `shadowrocket`; `shadowrocket` emits a `.conf` profile when set and Base64 share links otherwise |

Nodes and rules that are skipped or degraded during conversion are reported explicitly: YAML and CONF carry them in `#` header comments (`# Skipped nodes:` / `# Degraded:`), Base64 share links and sing-box JSON in the `X-Laowang-Report` HTTP response header (URI-encoded JSON).

### Subscription merging

```http
POST /api/merge
Content-Type: application/json

{
  "urls": ["https://example.com/sub1", "https://example.com/sub2"],
  "target": "clashmeta",
  "dedupe": true,
  "emoji": true,
  "sort": false,
  "rulePreset": "personal"
}
```

Preview nodes: `POST /api/merge/preview`.

### Node health check

```http
POST /api/health/check
Content-Type: application/json

{
  "url": "https://example.com/sub",
  "timeout": 5000,
  "concurrent": 10,
  "exportTarget": "v2rayn"
}
```

Raw node content works too: `{"content": "ss://...\nvmess://...", "exportTarget": "clashmeta"}`. A single check tests at most 100 nodes; `timeout` is clamped to 250–10000 ms and `concurrent` to 1–10.

### Short links

```http
POST /api/shortlink
Content-Type: application/json

{
  "url": "https://example.com/api/convert?target=clashmeta&url=...",
  "code": "my-profile"
}
```

Other endpoints: `GET /api/shortlink/list` · `GET /api/shortlink/:code/stats` · `DELETE /api/shortlink/:code` · `GET /api/targets` · `GET /api/rules/presets` · `GET /healthz`

When `ADMIN_TOKEN` is set, creating, listing and deleting short links requires the token: the `X-Admin-Token: <token>` header (preferred) or the `?token=<token>` query parameter. Following a short link (`GET /s/:code`) and single-link stats are always public. The web console keeps the admin token only in sessionStorage (cleared when the tab closes) and sends it as a header. Never put the token in a public URL: `?token=` ends up in browser history and server logs.

## 💻 Local Development

Requires Node.js `>=20.19.0`.

```bash
npm ci
npm run server   # terminal 1: backend
npm run dev      # terminal 2: Vite frontend
```

Production: `npm run build` then `NODE_ENV=production npm run server` (Windows PowerShell: `$env:NODE_ENV = "production"` then `npm run server`).

## ✅ Tests and Quality Gates

```bash
npm test       # compatibility matrix, protocol parsing/output, API, short link persistence, SSRF, Docker security config, frontend production build
npm run build
npm run audit
```

Pushes to `main` run tests, build and audit in GitHub Actions and publish:

```text
ghcr.io/njryadmin/laowang-sub-converter:latest
ghcr.io/njryadmin/laowang-sub-converter:main
ghcr.io/njryadmin/laowang-sub-converter:sha-xxxxxxx
```

## 🩺 FAQ

- **The browser says the connection was refused**: the Compose `PORTS` column should show `0.0.0.0:3000->3000/tcp`; also check the cloud security group and host firewall (`ss -lntp | grep :3000`, `curl http://127.0.0.1:3000/healthz`).
- **The container keeps restarting**: `docker logs --tail=200 laowang-sub-converter`, `docker inspect laowang-sub-converter --format 'Exit={{.State.ExitCode}} Error={{.State.Error}} Restart={{.RestartCount}}'`, then `docker compose pull && docker compose up -d --force-recreate` in the install directory.
- **The page is blank or the menu does not respond**: update to the latest image and hard-refresh (`Ctrl + F5`); the production build ships all pages in a single compressed JS bundle.
- **Short link list fails**: `sudo chown -R 10001:10001 /opt/laowang-sub-converter/data && sudo chmod 750 /opt/laowang-sub-converter/data && docker restart laowang-sub-converter`.
- **Short link management returns 401**: `ADMIN_TOKEN` is set but the request carries no or a wrong token — enter it in the admin-token field on the short link page, or send the `X-Admin-Token` header (preferred) / `?token=` for API calls; recreate the container after changing the token.
- **Requests return 429**: the global rate limiter fired (default 300 requests per IP per minute); wait the `Retry-After` seconds, or tune `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` and recreate the container.

<a id="security"></a>

## 🔒 Security

- The backend refuses localhost, private IPs, link-local and reserved addresses by default; every subscription redirect is re-checked; subscription responses have timeout and size limits.
- Node checks are bounded: at most 100 nodes per request, `timeout` clamped to 250–10000 ms, `concurrent` clamped to 1–10.
- Global rate limiting: 300 requests per IP per minute by default; over the limit the server answers `429` with a `Retry-After` header. Counts live only in memory and reset on restart.
- Optional short link admin auth: set `ADMIN_TOKEN` and creating, listing and deleting short links require the token (constant-time comparison for equal lengths). **Without `ADMIN_TOKEN`, short link management is unauthenticated** and the startup log prints a warning. For any public deployment set a long random token (e.g. `openssl rand -hex 32`) and prefer the header over the URL parameter.
- The container runs as a non-root user with a read-only root filesystem and `no-new-privileges`.
- This is a subscription processing tool; it does not verify whether a node's source is legal or trustworthy. Do not process sensitive subscriptions from unknown sources.

To report a security issue, follow [SECURITY.md](SECURITY.md) — report privately, do not open a public issue.

## 🤝 Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md); changes are tracked in [CHANGELOG.md](CHANGELOG.md).

## 📄 License

[MIT](LICENSE)

## 🙏 Acknowledgements

Thanks to the open-source community for discussion and feedback. This project is shared in the [LINUX DO](https://linux.do/) community.
