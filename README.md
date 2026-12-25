# 🚀 LaoWang Sub Converter

自托管的代理订阅**转换 · 合并 · 检测 · 分发**平台：Vue 控制台 + Node.js API + 持久化短链接，提供 `linux/amd64` / `linux/arm64` 生产 Docker 镜像。

[![Docker Build and Publish](https://github.com/Njryadmin/laowang-sub-converter/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/Njryadmin/laowang-sub-converter/actions/workflows/docker-publish.yml)
[![GitHub Container Registry](https://img.shields.io/badge/GHCR-latest-2496ED?logo=docker&logoColor=white)](https://github.com/Njryadmin/laowang-sub-converter/pkgs/container/laowang-sub-converter)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20.19-339933?logo=node.js&logoColor=white)](package.json)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> 🍴 **本仓库是 [tony-wang1990/laowang-sub-converter](https://github.com/tony-wang1990/laowang-sub-converter) 的 fork**，在上游全部功能基础上新增 `personal` 个人规则模板与可挂载的自定义规则模板，详见[本 fork 新增](#fork-additions)与[自定义分流规则模板](#custom-presets)。
> 🌐 上游在线演示：[https://sub.199060.xyz](https://sub.199060.xyz) —— 原项目演示站，本 fork 未单独部署在线演示。
> 🇬🇧 [English](README_EN.md)

## 🖼️ 界面预览

![演示：粘贴订阅链接 → 选择 Clash → 生成可导入配置](docs/images/demo.gif)

> 演示使用本地示例订阅（`demo.example.com` 假节点），约 10 秒看完核心流程。

![LaoWang Sub Converter 总览](docs/screenshots/production-home.png)

<details>
<summary>查看更多界面（订阅转换 / 订阅合并 / 短链接管理）</summary>

### 订阅转换

![订阅转换](docs/screenshots/production-converter.png)

### 订阅合并

![订阅合并](docs/screenshots/production-merge.png)

### 短链接管理

![短链接管理](docs/screenshots/production-shortlink.png)

</details>

## ✨ 核心功能

**12 种输入协议 · 21 个目标客户端 · 1 套内置规则模板**（`personal`，来自 [Njryadmin/personal-rules](https://github.com/Njryadmin/personal-rules)，另支持挂载自定义模板）；转换、合并、节点检测、短链接四合一，另有 SSRF 防护、全局限流、可选 `ADMIN_TOKEN` 鉴权、非 root 只读容器。

- 🔄 **订阅转换**：输入订阅地址，生成 YAML、JSON、CONF 或分享链接。
- 🧬 **订阅合并**：批量拉取最多 20 个订阅，支持精确去重、排序、关键词过滤、重命名与地区标识。
- 🧳 **客户端兼容过滤**：按目标客户端实际支持范围输出节点；没有兼容节点时返回明确错误，不生成空配置。
- 🩺 **节点检测**：从部署服务器检测节点 TCP 连通性与延迟，并导出在线节点。
- 🌍 **双线节点拨测**：服务端并行拉取凤凰城（北美）与苏黎世（欧洲）两台拨测接口的实时延迟数据，前端经同源 `/api/nodeprobe` 调用（避免混合内容拦截）；拨测目标由两台接口白名单固定，不接受用户指定目标。
- 🔗 **短链接管理**：为长订阅地址生成固定短码，支持访问次数统计、列表管理和删除。
- 📱 **二维码导入**：转换结果可生成订阅二维码；分享链接格式可按节点生成二维码。
- 🧩 **规则模板**：内置模板只剩一套 `personal`（来自 [Njryadmin/personal-rules](https://github.com/Njryadmin/personal-rules) 的个人规则全量模板；原 `basic` / `standard` / `developer` / `gaming` / `streaming` 五套内联模板已移除），支持 `rules.json` 挂载自定义模板。
- 🔀 **sing-box 规则模板**：`singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm` 6 个目标现在支持规则模板，Clash 语法的 `personal` 预设被翻译成 sing-box 的 `route.rules` + `route.rule_set`（远程 `.srs` 二进制规则集）。
- 🧾 **显式上报**：被跳过（skipped）或降级（degraded）的节点与规则不再静默丢弃，YAML 与 CONF 写在文件头 `#` 注释里，Base64 分享链接与 sing-box JSON 走 HTTP 响应头 `X-Laowang-Report`。
- 🐳 **生产部署**：非 root 容器、只读文件系统、健康检查、持久化数据目录与多架构镜像。

<a id="fork-additions"></a>

## 🍴 本 fork 新增

相对上游 [tony-wang1990/laowang-sub-converter](https://github.com/tony-wang1990/laowang-sub-converter)，本 fork 增加自定义分流规则模板能力，并把内置模板收敛为一套 `personal`：

- **内置模板只剩一套**：原先内联的 `basic` / `standard` / `developer` / `gaming` / `streaming` 五套模板已删除，只保留 `personal`；`/api/rules/presets` 现在返回 `personal`，外加用户通过 `${DATA_DIR}/rules.json` 挂载的自定义模板。

- **个人规则模板 `personal`**：按 [Njryadmin/personal-rules](https://github.com/Njryadmin/personal-rules) 的 `config/policy.json` 与 `dist/mihomo/profile.yaml` 生成 **22 个策略组 · 36 个 rule-provider · 39 条规则**（内容在 `server/presets/personal.json`，`rule-providers` 指向该仓库 `dist/rules/*.list` 的 raw + jsDelivr 双源，其中 `fakeip-filter` / `trackers` 两套 4 个是 DNS 专用规则集、供 `dns.fake-ip-filter` 引用，顶部含 `DOMAIN,self.events.data.microsoft.com,DIRECT` 直连例外、末段含 3 条 `DST-PORT` 非标端口规则）。
  - **mihomo 系目标改用二进制 `.mrs`**：`fakeip-filter` / `trackers` / `networktest` / `microsoft` 是纯域名集，personal-rules 为它们发布了 `.mrs`（domain 行为），转换时自动切换（`format: mrs`、`behavior: domain`、URL 换成同名 `.mrs`）。下载体积降 60%~72%（`fakeip-filter` 17.9 KB → 5.6 KB，`networktest` 55.0 KB → 15.6 KB），匹配走 trie 命中而不是逐条扫规则——`fakeip-filter` 每次 DNS 查询都要过一遍，受益最直接。
  - **混合规则集用拆分产物**：personal-rules 把含 IP / 关键词 / 进程规则的集合按语义拆成 `dist/rules/parts/` 下的几份——域名部分（`domain` 行为 MRS）、网段部分（拆成「匹配前解析」与「永不解析」两份 `ipcidr` 行为 MRS，后者配 `no-resolve` 的 RULE-SET）、其余条目（classical 文本）。转换时每个 part 用**同一个 target**，所以路由结果与整集 classical 一致；客户端下载的规则集体积从 14.8 MB 降到 3.6 MB（-76%，`ads` 9.17 MB → 2.38 MB，`cn` 3.21 MB → 567 KB，`cnip` 517 KB → 119 KB；这是每个源一份的量，客户端同时挂 raw 与 jsDelivr 两个 provider）。Shadowrocket 仍读 `.list`、sing-box 仍读 `.srs`、Stash 与经典 Clash 保持 classical text。实测对比见 [docs/protocol-support.md](docs/protocol-support.md) 第 7 章。
  - 🚀 `Select`（`includeAll`）收纳全部订阅节点供单独选择；🚀 `Proxies` 是 `MATCH` 最终出口，首项 `Select`；🛰️ `Proxy` 候选与 `Proxies` 相同但不引用它（避免回环）。
  - 9 个业务组 🤖 `AI` / 📲 `Telegram` / 🎥 `Streaming` / 💬 `Social` / 🎮 `Game` / 💳 `Payment` / 🔍 `Google` / 🪟 `Microsoft` / 🍎 `Apple` 只列候选组、不展开节点：`Proxies` → `Select` → 6 个地区组 → 3 个补充组（🤖 `AI` 末位带 `DIRECT`，🎮 `Game` / 🪟 `Microsoft` / 🍎 `Apple` 首项为 `DIRECT`）。
  - 6 个地区 url-test 组 🇭🇰 `HongKong` / 🇹🇼 `Taiwan` / 🇯🇵 `Japan` / 🇸🇬 `Singapore` / 🇺🇸 `United States` / 🇰🇷 `Korea` + 3 个补充 url-test 组 🌐 `Other` / 🏠 `HomeBroadband` / 💰 `LowRate`；健康检查统一 `http://www.gstatic.com/generate_204`、`interval: 300`、`tolerance: 150`。🔌 `NonstandardPort` 默认 `DIRECT`，可切到 `Proxies`。
  - `nodeFilter` 在转换前剔除订阅信息类伪节点（官网/客服邮箱/剩余流量/套餐到期等）；`filter` 组没有匹配节点时整组省略并自动清理其它组候选里的引用，不会回退成全部节点。
- **自定义模板挂载**：把 JSON 模板放到 `${DATA_DIR}/rules.json`（或 `RULES_FILE` 指定路径）即可新增或覆盖模板，修改后下一次请求生效，Docker 无需重建镜像；仓库根目录的 `rules.example.json` 可直接改用。
- **分组能力扩展**：策略组支持 `includeAll`（追加全部节点）与 `filter`（节点名正则，支持 `(?i)` 前缀；无匹配时整组省略并清理引用）；模板可声明 `nodeFilter` 与 `ruleProviders`（输出为 `rule-providers`）。
- **前端下拉动态化**：转换页与合并页的「分流规则模板」下拉从 `/api/rules/presets` 加载，自定义模板显示自身名称。
- **模板再生成脚本**：`node scripts/build-personal-preset.mjs ../personal-rules` 在 personal-rules 更新后重新生成预设。
- **协议能力模型集中管理**：9 个家族档案集中在 `shared/protocols.js`（mihomo / clash / singbox / surge / surfboard / quantumultx / loon / shadowrocket / share），`shared/targets.js` 由家族派生每个目标的声明节点类型与规则模板能力位（`full` / `inline` / `none`）。
- **sing-box 规则模板支持**：`singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm` 6 个目标新增规则模板支持，Clash 语法的预设被翻译成 sing-box 的 `route.rules` + `route.rule_set`（远程 `.srs` 二进制规则集），每个策略组对应一个 selector / urltest outbound。
- **转换结果显式上报**：跳过的节点与降级的规则不再静默丢弃；YAML 与 CONF 写在文件头 `#` 注释里，Base64 分享链接与 sing-box JSON 走 HTTP 响应头 `X-Laowang-Report`。
- **独立 GHCR 镜像**：推送 `main` 由 GitHub Actions 构建 `ghcr.io/njryadmin/laowang-sub-converter:latest`（amd64 + arm64）。

## 🔌 协议与客户端

### 输入协议

| 类型 | 支持 |
| --- | --- |
| Shadowsocks | SS、simple-obfs 插件 |
| ShadowsocksR | SSR |
| V2Ray/Xray | VMess、VLESS、VLESS Reality、Trojan |
| QUIC/新协议 | Hysteria、Hysteria2、TUIC、AnyTLS |
| 其他代理 | Snell、HTTP、SOCKS5 |
| 结构化配置 | Clash/Mihomo YAML、sing-box JSON |

### 输出目标

| 配置体系 | 客户端 |
| --- | --- |
| YAML | Clash、Clash Meta、Mihomo、Stash、Clash Verge、Clash Nyanpasu、FlClash |
| sing-box JSON | sing-box、Hiddify、NekoBox、SFA、SFI、SFM |
| CONF/文本 | Surge、Surfboard、Loon、Quantumult X、Shadowrocket（带 `rulePreset` 时输出 `.conf`） |
| 分享链接/Base64 | Shadowrocket（不带 `rulePreset`）、V2RayN、V2RayNG、V2RayU |

不同客户端支持范围不同：项目维护统一兼容矩阵，并为 Mihomo、Stash、Surge、Surfboard、Quantumult X、Loon、Shadowrocket（CONF 模式）和 sing-box 使用各自字段格式。完整的「21 个目标 × 协议 × 家族」支持矩阵见 [docs/protocol-support.md](docs/protocol-support.md)。

### 规则模板与显式上报

- **规则模板**：内置模板只有一套 `personal`。mihomo 系（`clashmeta` / `mihomo` / `stash` / `clashverge` / `clashnyanpasu` / `flclash`）、sing-box 系（`singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm`）和 `shadowrocket` 共 13 个目标可以直接使用；`clash`（经典 Clash）只认内联规则，模板里的 32 条 `RULE-SET` 与 1 条逻辑规则会被降级丢弃（条数写进文件头）；`surge` / `surfboard` / `quantumultx` / `loon` / `v2rayn` / `v2rayng` / `v2rayu` 不提供规则模板选项。
- **显式上报**：转换时跳过的节点和降级的规则都会写进结果，不再静默丢弃——YAML 与 CONF 写在文件头 `#` 注释（`# Skipped nodes:` / `# Degraded:`），Base64 分享链接与 sing-box JSON 走 HTTP 响应头 `X-Laowang-Report`。

## 🚀 快速部署

> ⚠️ **不支持 Vercel 一键部署**：本项目是长期运行的 Node.js 服务（转换、合并、节点检测、短链接持久化都需要后端和可写数据目录），静态 / Serverless 托管无法提供这些能力（仓库描述里旧的“Vercel 一键部署”说法有误，见 [CHANGELOG](CHANGELOG.md)）。请用下面的 Docker / 一键脚本部署。

**系统要求**：Linux（Ubuntu、Debian、Rocky Linux、AlmaLinux、CentOS 等）· `amd64` 或 `arm64` · 对外开放一个 TCP 端口（默认 `3000`）· root 或 `sudo`。

### 一键安装

```bash
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash
```

脚本会自动安装或复用 Docker、拉取生产镜像、创建持久化目录并等待健康检查。

| 项目 | 默认值 |
| --- | --- |
| 镜像 | `ghcr.io/njryadmin/laowang-sub-converter:latest` |
| 安装目录 | `/opt/laowang-sub-converter` |
| 数据目录 | `/opt/laowang-sub-converter/data` |
| 宿主机端口 | `3000` |
| 容器用户 | `10001:10001` |

访问 `http://服务器公网IP:3000`，健康检查 `curl http://127.0.0.1:3000/healthz`（正常返回 `{"status":"ok","timestamp":"..."}`）。

### 自定义端口

```bash
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" |
  sudo env PORT=8080 bash
```

同时在云服务器安全组和系统防火墙放行对应端口。

### 更新 / 状态 / 日志 / 卸载

```bash
# 更新（安装目录手动方式亦可：docker compose pull && docker compose up -d --force-recreate）
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash -s update

# 状态 / 实时日志 / 删除容器（保留短链接数据）
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash -s status
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash -s logs
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" | sudo bash -s uninstall
```

### Docker Compose

- **拉取镜像（推荐）**：用下面的 `docker-compose.yml`（GHCR 镜像 + `./data` 绑定挂载），执行 `mkdir -p data && sudo chown -R 10001:10001 data && sudo chmod 750 data && docker compose pull && docker compose up -d`。
- **仓库自带文件**：根目录 `docker-compose.yml` 为本地构建（`build: .`）+ 命名卷 `laowang-data`，执行 `docker compose up -d --build`，再 `docker compose ps` / `curl http://127.0.0.1:3000/healthz` 检查。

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
      PUBLIC_BASE_URL: "" # 使用域名时改为 https://你的域名，见“HTTPS 与反向代理”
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

### HTTPS 与反向代理

用 Nginx Proxy Manager / Caddy / Nginx 前置域名与 HTTPS（NPM 新建 Proxy Host：Scheme `http`、Forward Port `3000`，按需开启 Websockets，SSL 申请证书并启用 Force SSL）。使用域名时设置 `PUBLIC_BASE_URL`，生成的短链接才会用正确的 HTTPS 地址：

```bash
curl -fsSL "https://raw.githubusercontent.com/Njryadmin/laowang-sub-converter/main/scripts/deploy.sh?$(date +%s)" |
  sudo env PUBLIC_BASE_URL=https://sub.example.com bash
```

已有部署可编辑 `/opt/laowang-sub-converter/docker-compose.yml` 的 `environment.PUBLIC_BASE_URL` 后 `docker compose up -d --force-recreate`。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 容器内服务监听端口 |
| `DATA_DIR` | `/app/data` | 短链接与自定义规则模板的数据目录 |
| `RULES_FILE` | `${DATA_DIR}/rules.json` | 自定义规则模板 JSON 路径，见[自定义分流规则模板](#custom-presets) |
| `PUBLIC_BASE_URL` | 空 | 生成短链接时使用的公网根地址 |
| `TRUST_PROXY` | `1` | Express 信任的反向代理跳数或规则 |
| `ALLOW_PRIVATE_SUBSCRIPTION_URLS` | `0` | 是否允许后端访问 localhost、内网 IP 和 `.local` 域名 |
| `ADMIN_TOKEN` | 空（不设） | 短链接管理口令。设置后创建 / 列表 / 删除短链接须携带（`X-Admin-Token` 头或 `?token=`）；不设置则无鉴权并在启动日志打印警告，见[安全说明](#security) |
| `RATE_LIMIT_WINDOW_MS` | `60000` | 全局限流窗口（毫秒） |
| `RATE_LIMIT_MAX` | `300` | 每个 IP 每窗口允许的请求数；`0` 关闭限流（不推荐用于公网） |

默认禁止访问私有地址以降低公网部署的 SSRF 风险；仅在可信内网、自用且确实需要拉取内网订阅时启用（`sudo env ALLOW_PRIVATE_SUBSCRIPTION_URLS=1 bash`）。

### 数据与备份

- 短链接：`/app/data/shortlinks.json`；自定义规则模板：`/app/data/rules.json`（一键脚本部署对应宿主机 `/opt/laowang-sub-converter/data/`）。
- 备份：`sudo cp -a /opt/laowang-sub-converter/data "/opt/laowang-sub-converter/data-backup-$(date +%Y%m%d-%H%M%S)"`
- 数据目录不能归 `root:root`（容器用 UID/GID `10001:10001`）；短链接存储报错时执行 `sudo chown -R 10001:10001 /opt/laowang-sub-converter/data && sudo chmod 750 /opt/laowang-sub-converter/data`。

<a id="custom-presets"></a>

## 🧩 自定义分流规则模板

支持“分流规则模板”的目标：YAML 目标（`clash` / `clashmeta` / `mihomo` / `stash` / `clashverge` / `clashnyanpasu` / `flclash`）、sing-box 目标（`singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm`）与 `shadowrocket`。通过转换接口的 `rulePreset` 参数或页面「高级转换选项 → 分流规则模板」选择。模板来源按优先级合并，同 id 时后面的覆盖前面的：

| 来源 | 位置 | 说明 |
| --- | --- | --- |
| 内置预设 | `server/presets/*.json` | 只有 `personal` 一套：来自 [Njryadmin/personal-rules](https://github.com/Njryadmin/personal-rules) 的分组与规则顺序，使用 `rule-providers` + `RULE-SET`，需支持规则集提供者的客户端（mihomo 系 / sing-box 系 / Shadowrocket） |
| 自定义 JSON 模板 | `${DATA_DIR}/rules.json`（或 `RULES_FILE` 路径） | 可新增模板或覆盖已有 id，修改后无需重启，下一次请求即生效 |

**挂载自定义模板（Docker 不重建镜像）**：`rules.example.json` 是可改用示例，放到数据目录即可：

```bash
# 绑定挂载 ./data 的部署
sudo cp rules.example.json ./data/rules.json
sudo chown 10001:10001 ./data/rules.json

# 命名卷部署（仓库自带 docker-compose.yml）
docker cp rules.example.json laowang-sub-converter:/app/data/rules.json
```

或单独挂载：`- ./rules.json:/app/data/rules.json:ro`。

```bash
curl "http://127.0.0.1:3000/api/convert?target=mihomo&url=<订阅>&rulePreset=my-rules" -o config.yaml
curl http://127.0.0.1:3000/api/rules/presets
```

### 模板格式

```json
{
  "presets": {
    "my-rules": {
      "name": "我的分流模板",
      "description": "显示在下拉框提示中的说明",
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

- `groups[].type`：`select`、`url-test`、`fallback`、`load-balance`、`relay`；`url-test` / `fallback` / `load-balance` 自动纳入全部节点。
- `groups[].includeAll`：`true` 时把全部节点追加到该组的 `proxies`。
- `groups[].filter`：按节点名正则筛选（支持 `(?i)` 前缀）；无匹配时整组省略并从其它组候选中剔除，不会用全部节点兜底，也不留空组或悬空引用；引用被省略组的规则同样被丢弃。
- `nodeFilter`（可选）：转换前按节点名正则筛选一次（支持 `(?i)`），不匹配的节点既不进 `proxies` 也不进任何策略组，用于剔除信息类伪节点；全部不匹配则忽略该过滤。
- `ruleProviders`（可选）：原样输出为 `rule-providers`，供 `RULE-SET,<名称>,<策略>` 引用，仅 mihomo / Clash.Meta 等客户端可解析；sing-box 系目标会把它翻译成 `route.rule_set` 远程 `.srs` 规则集。
- `rules`：规则字符串数组，顺序即匹配顺序。
- 模板 id（`presets` 的键）只能由字母、数字、`_`、`-` 组成，以字母或数字开头，最长 32 个字符；不符合的会被跳过。
- 加载时校验规则引用的策略组、策略（`DIRECT` / `REJECT` 等）与 `rule-providers` 名称；引用不存在的规则会被丢弃并在服务日志打印 `[rules]` 警告；JSON 损坏或校验不通过的整个模板会被忽略，不影响内置预设。

`personal` 预设的分组与规则来自 `Njryadmin/personal-rules`（`config/policy.json` 与 `dist/mihomo/profile.yaml`），内容维护在 `server/presets/personal.json`；personal-rules 更新策略后可重新生成，其 `nodeFilter` 与 personal-rules `scripts/sync.ps1` 中 `proxy-providers.Subscribe.filter` 的排除词保持一致：

```bash
node scripts/build-personal-preset.mjs ../personal-rules
```

它使用 `RULE-SET`、`AND,((NETWORK,udp),(DST-PORT,443)),REJECT` 以及 3 条 `DST-PORT` 非标端口规则（`1-79` / `81-442` / `444-65535` → `🔌 NonstandardPort`），适用于 mihomo 系目标（`clashmeta` / `mihomo` / `stash` / `clashverge` / `clashnyanpasu` / `flclash`）、sing-box 系 6 个目标（`singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm`，翻译成 `route.rules` + `route.rule_set`）与 `shadowrocket`（把 `RULE-SET` 换成规则集 URL 并改写 `NETWORK` → `PROTOCOL`）；经典 `clash` 只认内联规则，模板里的 32 条 `RULE-SET` 与 1 条逻辑规则会被丢弃，条数写进文件头 `# Degraded:`，详见 [docs/protocol-support.md](docs/protocol-support.md)。

### Clash / Mihomo DNS 与 sniffer 配置

`clashmeta` / `mihomo` / `clashverge` / `clashnyanpasu` / `flclash` 这 5 个 mihomo 系目标按「先分流、再解析」的流水线输出 `sniffer:` + `dns:`（思路参考社区教程《手把手带你搞懂 Clash Meta 的 DNS 分流》，域名与规则集清单对齐上游 `personal-rules` 的 `dist/mihomo/profile.yaml`）：

- `sniffer`：`enable: true`、`force-dns-mapping: true`、`parse-pure-ip: true`、`override-destination: false`，嗅探 `HTTP`（80 / `8080-8880`）、`TLS`（443 / 8443）、`QUIC`（443 / 8443）。fake-ip + TUN 下靠嗅探还原真实域名，模板里的域名规则集才会命中。`override-destination` 取 `false` 是因为 mihomo 源码里 `RawSniffer.OverrideDest` 是普通 bool，省略即 `false`（官方 wiki 文案写「默认为 true」与源码不符）；嗅探到的域名仍用于规则匹配，只是不改写连接目标。`skip-dst-address` 跳过私有网段（`127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`100.64.0.0/10`、`169.254.0.0/16`、`::1/128`、`fc00::/7`、`fe80::/10`）与 Telegram DC 网段，避免嗅探改写 NAS / 设备发现类连接的目的地址。
- `fake-ip`：`enhanced-mode: fake-ip`、`fake-ip-range: 198.18.0.1/16`、`fake-ip-filter-mode: blacklist`。`personal` 模板的 `fake-ip-filter` 是 `rule-set:fakeip-filter`、`rule-set:trackers` 加 `+.lan` / `+.local` / `+.in-addr.arpa`（对应 `rule-providers` 里 4 个 DNS 专用规则集 `fakeip-filter` / `fakeip-filter-cdn` / `trackers` / `trackers-cdn`）；其余模板没有这两个规则集，退回静态列表 `*.lan` / `*.local` / `*.arpa` / `time.*.com` / `ntp.*.com` / `+.market.xiaomi.com` / `localhost.ptlogin2.qq.com` / `*.msftncsi.com` / `www.msftconnecttest.com`。
- `nameserver-policy`（分流层，由模板真实规则推导）：把「按规则会直连或被拦」的域名交给国内 DNS `223.5.5.5 / 119.29.29.29 / https://doh.pub/dns-query / https://dns.alidns.com/dns-query`，固定有 `+.lan` / `+.local` / `+.in-addr.arpa` 三个键。
  - 模板带 `rule-providers` 时（`personal`）：每条 `RULE-SET,<名称>,<DIRECT|REJECT>` 生成 `rule-set:<名称>` 键，实际得到 `private` / `ads-domain` / `ads-rest` / `adult` / `networktest` / `cn-domain` / `cn-rest` / `cnip-rest` 及其 `-cdn` 变体共 16 个；走代理的规则集（`ai` 等）不进这张表。拆分出来的 `ipcidr` part 只有网段、不能参与按域名匹配的 DNS 策略，因此被排除。
  - 不带 `rule-providers` 的自定义内联模板：指向 `DIRECT` / `REJECT` 或「只解析成 `DIRECT` / `REJECT` 的组」的 `DOMAIN` / `DOMAIN-SUFFIX` 规则转成 `+.域名` 键，例如得到 `+.cn` / `+.baidu.com` / `+.bilibili.com` / `+.qq.com` / `+.taobao.com`；只有本地三个键时则不额外生成。
- `nameserver`：`https://8.8.8.8/dns-query#RULES` / `https://1.1.1.1/dns-query#RULES`，其余域名（都是要走代理的）用 DoH 经代理解析；`#RULES` 表示 DNS 连接按路由规则出网，不依赖具体策略组名。推断：fake-ip 下真实解析发生在建连时，`#RULES` 已让 DNS 走到与流量相同的策略组，因此不再输出逐服务（`#<策略组>`）的 `nameserver-policy`——该推断未在真实代理出口上逐域名验证。`prefer-h3: false`、`respect-rules: false`、`use-hosts: true`、`use-system-hosts: true`（均与 mihomo 默认值一致；写成 `false` 会让 `hosts` 与系统 hosts 全部失效）。不输出 `fallback` 与 `fallback-filter`：mihomo 只在 `fallback` 非空时才解析 `fallback-filter`（`config.parseDNS`），空数组属于无效配置。
- `hosts`（顶层）：把 `direct-nameserver` 用的 DoH 端点钉死在权威地址——`dns.alidns.com` → `223.5.5.5` / `223.6.6.6`，`doh.pub` → `120.53.53.53` / `1.12.12.12`（`ipv6: false`，不带 IPv6 地址）。这样被劫持的解析结果无法把加密 DNS 指向采集端。
- `direct-nameserver`：`223.5.5.5 / 119.29.29.29 / https://doh.pub/dns-query / https://dns.alidns.com/dns-query`，配合 `direct-nameserver-follow-policy: true` 给 fake-ip 下真正直连的连接补一次真实解析，并继续遵守 `nameserver-policy`。
- `default-nameserver` / `proxy-server-nameserver`：`223.5.5.5 / 119.29.29.29`，只用来解析节点域名与 DoH 主机名（先解鸡生蛋）。`ipv6: false`，跟随 `personal-rules` 的 profile，没有采用教程里的 `ipv6: true`。
- `stash` 与旧版 `clash` 不能解析 mihomo 专有字段，继续输出保守块：`fake-ip` + `nameserver: https://223.5.5.5/dns-query / https://1.12.12.12/dns-query` + `fallback: https://1.1.1.1/dns-query / https://8.8.8.8/dns-query` + `fallback-filter: geoip: true, geoip-code: CN, ipcidr: 240.0.0.0/4`；`stash` 带 `proxy-server-nameserver`，旧版 `clash` 不带，两者都不输出 `sniffer`。
- 生成的 YAML 已用 mihomo 内核 `-t` 校验通过（含 `personal` 模板），并用真实 mihomo 进程做过 DNS 分层验证：`www.google.com` / `github.com` / `www.baidu.com` 返回 fake-IP（`198.18.0.x`），命中 `fakeip-filter` 的 `www.cmbchina.com` 经国内 DNS 返回真实 CDN 地址（`58.33.159.53`），`test.local` 返回 NXDOMAIN，运行日志无 DNS 报错；`#RULES` 生效证据为日志中的 `[TCP] dial 🚀 Proxies (match Match/) mihomo --> 8.8.8.8:443`。**尚未在真实客户端/真机上逐域名验证代理出口下的 DNS 分流结果**。`nameserver-policy` / `fake-ip-filter` 引用 classical 规则集时 mihomo 会提示 `X provider is Classical, only matching it contain domain rule`（只取其中的域名规则），属预期。

### Shadowrocket CONF 输出

`shadowrocket` 目标默认输出 Base64 分享链接；只要带上 `rulePreset`（页面选择任一模板即可），就改为输出 Surge 兼容的 `.conf`：`[General]`、`[Proxy]`（节点行）、`[Proxy Group]`（策略组行，没有任何可切换组时整段省略）、`[Rule]`（规则行）、`[URL Rewrite]`。写法依据公开的 Shadowrocket 配置样本与字段说明生成：

- `[General]` 固定写入 `bypass-system = true`、`skip-proxy = …`、`tun-excluded-routes = …`（14 个私有与保留网段不进 TUN，只处理 TCP）与 DNS 策略：`dns-server = https://doh.pub/dns-query,https://dns.alidns.com/dns-query,223.5.5.5,119.29.29.29`（国内 DoH 优先、纯 IP DNS 兜底）、`fallback-dns-server = https://1.1.1.1/dns-query#proxy`（上面全部无应答时经 Cloudflare DoH 走代理兜底）、`dns-direct-system = false`（直连域名解析失败不静默退回系统 DNS）、`dns-direct-fallback-proxy = true`（直连域名解析失败时改走代理重试）、`ipv6 = false`、`prefer-ipv6 = false`、`private-ip-answer = true`（解析到 `192.168.*` 等私有地址视为正常应答，不当作 DNS 劫持强行走代理）。不再输出参考文档里查不到的 `direct-dns-server` / `proxy-dns-server`。
- 策略组精简（Shadowrocket 专用）：Shadowrocket 会把每个策略组平铺在手机上，`personal` 的 20 来个组原本共享同一批候选，看不出该选哪个。转换时先把每个 `select` 组的成员按原默认走向裁到 1～2 项：
  - `MATCH` / `FINAL` 指向的终端策略组（`personal` 的 `🚀 Proxies`、自定义模板的终端组）裁成 `select,PROXY`——Shadowrocket 内置的 `PROXY` 跟随首页当前手动选择的节点，用户只需在首页选节点；
  - 原默认走代理的组（`🤖 AI`、`📲 Telegram`、`🎥 Streaming`、`💬 Social`、`💳 Payment`、`🔍 Google`、`🛰️ Proxy` 等，或首项指向节点/组）同样裁成 `select,PROXY`；
  - 原首项是 `DIRECT` 的组（`🪟 Microsoft`、`🍎 Apple`、`🎮 Game`、`🔌 NonstandardPort`）裁成 `select,DIRECT,PROXY`，仍默认直连，需要时可切到 `PROXY`；首项是 `REJECT` 的组裁成 `select,REJECT`；只含 `DIRECT` 的组保持 `select,DIRECT`；
  - 只考虑被规则引用到的组：`personal` 的 `🚀 Select`（全节点池）、`🌐 Other` 与地区 `url-test` 组不再出现，既缩短列表也省掉没人使用的自动测速；被规则直接引用的 `url-test` 组仍原样保留（带 `url` / `interval` / `tolerance`）。
- 空壳策略组清理（Shadowrocket 专用）：裁完后只剩**一个**内置策略的 `select` 组（即上面裁成 `select,PROXY` / `select,DIRECT` / `select,REJECT` 的组）已经没有任何可选项，等于空壳——转换时直接删掉该组，并把引用它的规则改写成那个内置策略（规则本身不会悬空）：
  - `personal`：`🚀 Proxies` / `🛰️ Proxy` / `🤖 AI` / `📲 Telegram` / `🎥 Streaming` / `💬 Social` / `💳 Payment` / `🔍 Google` 全部消失，对应规则直接写 `PROXY`，`FINAL,🚀 Proxies` 变成 `FINAL,PROXY`；`[Proxy Group]` 只剩 4 个真正可切换的开关组 `🎮 Game` / `🪟 Microsoft` / `🍎 Apple` / `🔌 NonstandardPort = select,DIRECT,PROXY`；
  - 规则本来就全部指向内置策略的模板（例如规则只写 `DIRECT` / `REJECT` 的自定义模板）：`[Proxy Group]` 整段省略，规则直接写 `PROXY` / `DIRECT` / `REJECT`，末尾 `FINAL,PROXY`；
  - 自定义模板里被裁成单一内置策略的组（例如名为 `Proxy` 的终端组）同样消失，规则改写成 `PROXY`。
  - `DIRECT` / `REJECT` / `PROXY` 三个内置名会被保留，节点或组撞名时加 ` #2` 后缀，规则里的引用同步改名。
  - 注意：不带 `[Proxy Group]` 段的配置与 `PROXY` 跟随首页节点均依据 Shadowrocket 手册与社区配置推断，**尚未在 iOS 真机上验证**。
- `MATCH,<策略>` → `FINAL,<策略>`；`RULE-SET,<provider>,<策略>` → `RULE-SET,<provider 的 url>,<策略>`。`personal` 预设每个规则集带 raw.githubusercontent.com 与 jsDelivr 两个源，Shadowrocket 输出只保留 jsDelivr 镜像（raw 规则改写到 jsDelivr 并去重，因为 GitHub raw 国内无法直连）；没有镜像的自定义 provider 原样输出。`personal` 顶部的 `DOMAIN,self.events.data.microsoft.com,DIRECT` 原样输出在 `ai` 等 `RULE-SET` 之前，优先生效。
- `GEOIP,LAN,<策略>` 展开为 7 条私有网段 `IP-CIDR,<cidr>,<策略>,no-resolve`；复合规则中的 `NETWORK,udp|tcp` 改写为 `PROTOCOL,UDP|TCP`，其余规则类型按原顺序输出。
- 组类型 `select` / `url-test` / `fallback` / `load-balance` 原样输出（`relay` 降级为 `select`）；输出的 `select` 组都至少还剩两个可选项（`DIRECT,PROXY`），只剩一个内置策略的空壳组已按上面的规则删除，`url-test` 等自动组保留节点成员并带 `url` / `interval` / `tolerance`。
- 没有 Shadowrocket 本地节点行语法的节点（`SSR`、`VLESS Reality`、gRPC 传输、无 uuid/password 的 TUIC v4）会被跳过并记入 `# Skipped nodes:` 注释头；无法识别的规则类型跳过并记入 `# Dropped rules:`。这类订阅请继续使用默认的 Base64 分享链接。
- `[URL Rewrite]` 固定输出参考模板里的两条 302 重定向：`^https?://(www.)?g.cn https://www.google.com 302`、`^https?://(www.)?google.cn https://www.google.com 302`，把已停用的 `g.cn` / `google.cn` 跳到 `www.google.com`，让这些请求继续按 Google 的分流规则走代理。

## 🔌 API

### 订阅转换

```bash
curl "http://127.0.0.1:3000/api/convert?target=clashmeta&url=https%3A%2F%2Fexample.com%2Fsub" -o config.yaml
```

| 参数 | 说明 |
| --- | --- |
| `target` | 目标客户端，例如 `clashmeta`、`mihomo`、`singbox`、`surge`、`v2rayn` |
| `url` | URL 编码后的订阅地址 |
| `emoji` | 是否添加地区标识，`1` 或 `0`（识别常见国家/地区的中英文名与代码，已是国旗的保持原样，`🌐` 占位替换成对应国旗） |
| `udp` | 是否启用 UDP，`1` 或 `0` |
| `scert` | 是否跳过证书校验，`1` 或 `0` |
| `sort` | 是否按节点名称排序，`1` 或 `0` |
| `include` | 仅保留匹配关键词的节点，多个关键词用 `\|` 分隔 |
| `exclude` | 排除匹配关键词的节点，多个关键词用 `\|` 分隔 |
| `rename` | 重命名规则，例如 `旧名称->新名称` |
| `rulePreset` | 内置模板只有 `personal`，也可以是自定义模板 id。YAML 目标、sing-box 目标与 `shadowrocket` 生效；`shadowrocket` 带该参数输出 `.conf` 配置，不带时仍为 Base64 分享链接 |

转换结果里被跳过或降级的节点 / 规则会显式上报：YAML 与 CONF 写在文件头 `#` 注释（`# Skipped nodes:` / `# Degraded:`），Base64 分享链接与 sing-box JSON 走 HTTP 响应头 `X-Laowang-Report`（URI 编码的 JSON）。

### 订阅合并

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

预览节点：`POST /api/merge/preview`。

### 节点检测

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

也可提交原始节点内容：`{"content": "ss://...\nvmess://...", "exportTarget": "clashmeta"}`。单次最多 100 个节点，`timeout` 夹紧 250–10000 毫秒，`concurrent` 夹紧 1–10。

### 短链接

```http
POST /api/shortlink
Content-Type: application/json

{
  "url": "https://example.com/api/convert?target=clashmeta&url=...",
  "code": "my-profile"
}
```

其他接口：`GET /api/shortlink/list` · `GET /api/shortlink/:code/stats` · `DELETE /api/shortlink/:code` · `GET /api/targets` · `GET /api/rules/presets` · `GET /healthz`

设置了 `ADMIN_TOKEN` 时，创建、列表、删除短链接须携带口令：请求头 `X-Admin-Token: <你的 ADMIN_TOKEN>`（推荐）或查询参数 `?token=<你的 ADMIN_TOKEN>`。短链接跳转（`GET /s/:code`）与单个统计永远公开；Web 控制台的管理口令只保存在浏览器 sessionStorage（关闭标签页即清除），随请求以请求头发送。不要把口令写进公开 URL：`?token=` 会留在浏览器历史和服务器日志里。

## 💻 本地开发

要求 Node.js `>=20.19.0`。

```bash
npm ci
npm run server   # 终端 1：后端
npm run dev      # 终端 2：Vite 前端
```

生产模式：`npm run build` 后 `NODE_ENV=production npm run server`（Windows PowerShell 用 `$env:NODE_ENV = "production"` 再 `npm run server`）。

## ✅ 测试与质量门禁

```bash
npm test       # 兼容矩阵、协议解析输出、API、短链接持久化、SSRF、Docker 安全配置、前端构建
npm run build
npm run audit
```

推送到 `main` 后，GitHub Actions 会运行测试、构建和审计，并发布：

```text
ghcr.io/njryadmin/laowang-sub-converter:latest
ghcr.io/njryadmin/laowang-sub-converter:main
ghcr.io/njryadmin/laowang-sub-converter:sha-xxxxxxx
```

## 🩺 常见问题

- **浏览器提示连接被拒绝**：`docker compose ps` 的 `PORTS` 列应含 `0.0.0.0:3000->3000/tcp`；再查云安全组与系统防火墙（`ss -lntp | grep :3000`、`curl http://127.0.0.1:3000/healthz`）。
- **容器不断 Restarting**：`docker logs --tail=200 laowang-sub-converter`、`docker inspect laowang-sub-converter --format 'Exit={{.State.ExitCode}} Error={{.State.Error}} Restart={{.RestartCount}}'`，然后到安装目录 `docker compose pull && docker compose up -d --force-recreate`。
- **页面空白或菜单无反应**：更新到最新镜像后 `Ctrl + F5` 强制刷新（当前生产构建把所有页面打进单个压缩 JS 包）。
- **短链接列表报错**：`sudo chown -R 10001:10001 /opt/laowang-sub-converter/data && sudo chmod 750 /opt/laowang-sub-converter/data && docker restart laowang-sub-converter`。
- **短链接管理返回 401**：服务设置了 `ADMIN_TOKEN` 但请求没带对口令——控制台在短链接页「管理口令」框填写，API 加 `X-Admin-Token` 请求头（优先）或 `?token=`；改口令后需重建容器。
- **请求返回 429**：触发全局限流（默认每 IP 每分钟 300 次），按 `Retry-After` 秒数稍后重试，或调整 `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW_MS` 后重建容器。

<a id="security"></a>

## 🔒 安全说明

- 默认拒绝后端访问 localhost、私有 IP、链路本地地址和保留地址；每次订阅重定向都会重新检查；订阅响应有超时和大小限制。
- 节点检测有上限：单次最多 100 个节点，`timeout` 夹紧 250–10000 毫秒，`concurrent` 夹紧 1–10。
- 全局限流：默认每 IP 每分钟 300 次，超限返回 `429` + `Retry-After`；计数只在内存中，重启清零。
- 短链接管理可选鉴权：设置 `ADMIN_TOKEN` 后创建 / 列表 / 删除须携带口令（等长恒定时间比对）；**未设置时短链接管理无鉴权**，启动日志会打印警告。公开部署务必设置足够长的随机口令（如 `openssl rand -hex 32`），并优先用请求头而不是 URL 参数传递。
- 容器默认非 root、只读根文件系统 + `no-new-privileges`。
- 这是订阅处理工具，不负责验证节点来源是否合法或可信；请勿处理未知来源的敏感订阅。

发现安全问题请按 [SECURITY.md](SECURITY.md) 私密报告，不要直接公开提 Issue。

## 🤝 参与贡献

见 [CONTRIBUTING.md](CONTRIBUTING.md)；变更记录见 [CHANGELOG.md](CHANGELOG.md)。

## 📄 License

[MIT](LICENSE)

## 🙏 致谢

感谢开源社区的交流与反馈。本项目在 [LINUX DO](https://linux.do/) 社区分享，欢迎在社区里讨论使用中遇到的问题。
