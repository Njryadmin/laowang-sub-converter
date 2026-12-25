# 协议与客户端支持矩阵

本文件描述本服务**当前声明并实际输出**的能力：每个目标客户端能接收哪些节点类型、能承载哪种规则模板，以及转换过程中被跳过（skipped）或降级（degraded）的部分如何显式上报。

- 能力模型的唯一来源是 [`shared/protocols.js`](../shared/protocols.js)（家族档案）与 [`shared/targets.js`](../shared/targets.js)（目标定义）；本文件与代码不允许各写一份，能力表由家族档案派生，派生逻辑在 `shared/protocols.js` 的 `FAMILY_NODE_TYPES`。
- **声明节点类型**：该目标在转换时允许输出的节点类型。订阅里其它类型的节点会被跳过，并写进转换报告。
- **规则模板**：该目标能否使用 `rulePreset`，取值 `full` / `inline` / `none`，含义见[规则模板能力](#3-规则模板能力)。
- 证据强度分级见[证据分级](#6-证据分级)：部分客户端**未取得官方逐项文档**，其能力表依据现有实现与客户端公开的协议列表推断，不能当成官方逐项确认的事实。

## 1. 协议与家族能力

9 个家族覆盖 21 个目标。同一个家族里的目标共享同一份协议能力，只在输出格式上有差别。

| 家族 | 传输方式 | SS 插件 | TUIC | ShadowsocksR | VLESS | Snell | AnyTLS | Hysteria v1 | Hysteria2 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| mihomo | tcp / ws / grpc | obfs, obfs-local, v2ray-plugin | v4 + v5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| clash | tcp / ws | obfs | 不支持 | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ |
| singbox | tcp / ws / grpc | obfs, obfs-local, v2ray-plugin | 仅 v5 | ✗ | ✓ | ✓ | ✓ | ✓ | ✓ |
| surge | tcp / ws | obfs, obfs-local | 仅 v4 | ✗ | ✗ | ✓ | ✓ | ✗ | ✓ |
| surfboard | tcp / ws | obfs, obfs-local | 不支持 | ✗ | ✗ | ✓ | ✓ | ✗ | ✓ |
| quantumultx | tcp / ws | obfs | 不支持 | ✗ | ✓ | ✗ | ✓ | ✗ | ✗ |
| loon | tcp / ws | obfs, obfs-local | 不支持 | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ |
| shadowrocket | tcp / ws | obfs, obfs-local | 仅 v5 | ✗ | ✓ | ✓ | ✓ | ✗ | ✓ |
| share | tcp / ws / grpc | obfs, obfs-local, v2ray-plugin | v4 + v5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

几点说明：

- `obfs` 与 `obfs-local` 是同一个 simple-obfs 插件的两个名字，按同一个插件处理。
- `v2ray-plugin` 只有 **mihomo 系、sing-box 系和分享链接（share）** 支持；其它家族遇到带 `v2ray-plugin` 的 SS 节点会跳过该节点并上报。
- 传输方式指节点行能表达的传输：`tcp` / `ws` / `grpc`。家族不支持某个传输时，该节点被跳过并上报（例：`GRPC transport not supported by Surge`）。
- TUIC 版本按节点自身的形态区分：带 `token` 而无 `password` 的是 v4，带 `uuid` + `password` 的是 v5。
- `share` 家族指 Base64 分享链接（v2rayN / v2rayNG / v2rayU，以及 Shadowrocket 的默认输出）。链接本身能带全量字段，但导入链接的客户端各自只接受一部分协议，所以每个分享链接目标的声明节点类型由 `shared/targets.js` 单独收窄。

## 2. 21 个目标

| 目标 id | 名称 | 格式 | 家族 | 声明节点类型 | 规则模板 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| `clashmeta` | Clash Meta | yaml | mihomo | ss, vmess, trojan, http, socks5, ssr, vless, hysteria, hysteria2, tuic, snell, anytls（12） | full | 协议面最全，支持 `RULE-SET` 远程规则集 |
| `mihomo` | Mihomo | yaml | mihomo | 同上（12） | full | 与 `clashmeta` 同族同能力，输出 `sniffer:` + `dns:` |
| `stash` | Stash | yaml | mihomo | 同上（12） | full | hysteria 字段与 mihomo 不同，按 Stash 语法输出；不输出 `sniffer` |
| `clash` | Clash (classic) | yaml | clash | ss, vmess, trojan, http, socks5, ssr（6） | inline | 不支持 VLESS / Hysteria / TUIC / AnyTLS / Snell / gRPC，也没有 rule-provider；`personal` 预设降级为内联规则 |
| `clashverge` | Clash Verge | yaml | mihomo | 同上（12） | full | 桌面客户端，协议能力同 `clashmeta`，同样输出 `sniffer:` + `dns:` |
| `clashnyanpasu` | Clash Nyanpasu | yaml | mihomo | 同上（12） | full | 桌面客户端，协议能力同 `clashmeta`，同样输出 `sniffer:` + `dns:` |
| `flclash` | FlClash | yaml | mihomo | 同上（12） | full | Flutter 客户端，协议能力同 `clashmeta`，同样输出 `sniffer:` + `dns:` |
| `singbox` | sing-box | json | singbox | ss, vmess, trojan, http, socks5, vless, hysteria, hysteria2, tuic, snell, anytls（11） | full | 规则模板翻译成 `route.rules` + `route.rule_set`；无 ShadowsocksR outbound |
| `hiddify` | Hiddify | json | singbox | 同上（11） | full | 同 `singbox` |
| `nekobox` | NekoBox | json | singbox | 同上（11） | full | 同 `singbox` |
| `sfa` | SFA | json | singbox | 同上（11） | full | 同 `singbox` |
| `sfi` | SFI | json | singbox | 同上（11） | full | 同 `singbox` |
| `sfm` | SFM | json | singbox | 同上（11） | full | 同 `singbox` |
| `surge` | Surge | conf | surge | ss, vmess, trojan, http, socks5, hysteria2, tuic, snell, anytls（9） | none | 只支持 TUIC v4（token），TUIC v5 节点被跳过并上报；不提供规则模板选项 |
| `surfboard` | Surfboard | conf | surfboard | ss, vmess, trojan, http, socks5, hysteria2, snell, anytls（8） | none | 不支持 TUIC；不提供规则模板选项 |
| `quantumultx` | Quantumult X | text | quantumultx | ss, vmess, trojan, http, socks5, vless, anytls（7） | none | 不支持 TUIC / Snell / Hysteria；不提供规则模板选项 |
| `loon` | Loon | conf | loon | ss, vmess, trojan, http, socks5, ssr, vless, hysteria2, anytls（9） | none | 不支持 TUIC / Snell；不提供规则模板选项 |
| `shadowrocket` | Shadowrocket | base64（无预设）/ conf（带预设） | shadowrocket | ss, vmess, trojan, http, socks5, ssr, vless, hysteria2, tuic, snell, anytls（11） | full | 默认输出 Base64 分享链接；带 `rulePreset` 时输出 `.conf`，`RULE-SET` 换成规则集 URL |
| `v2rayn` | V2RayN | base64 | share | ss, vmess, vless, trojan, hysteria2, tuic, http, socks5, anytls（9） | none | 只输出分享链接；按 V2RayN 接受的协议子集收窄 |
| `v2rayng` | V2RayNG | base64 | share | ss, vmess, vless, trojan, http, socks5（6） | none | 只输出分享链接；按 V2RayNG 接受的协议子集收窄 |
| `v2rayu` | V2rayU | base64 | share | ss, vmess（2） | none | 只输出分享链接；只接受 ss / vmess |

目标特有的降级与跳过行为：

- **经典 Clash（`clash`）**：不支持 VLESS / Hysteria / TUIC / AnyTLS / Snell / gRPC，也没有 rule-provider。带 `personal` 预设时，预设里的 **32 条 `RULE-SET` 规则**和 **1 条逻辑规则**（`AND`）会被丢弃，并在文件头 `# Degraded:` 里写明条数；配置里不再出现 `rule-providers`。
- **sing-box 系（6 个目标）**：没有 ShadowsocksR outbound，SSR 节点被跳过并上报；TUIC 只支持 v5，v4 节点被跳过；Snell 只支持 v4 / v6，其它版本或不受支持的混淆方式会被跳过并上报。
- **Surge**：只支持 TUIC v4（token），TUIC v5 节点被跳过并上报。
- **Shadowrocket**：官方文档里的 `[Proxy]` 本地语法只有 ss / vmess / vless / http(s) / socks5 / trojan。VLESS Reality、gRPC 传输没有本地语法，SSR 也没有本地语法——但 Shadowrocket 能导入 `ssr://` 分享链接，所以**分享链接模式包含 SSR**，**CONF 模板模式跳过 SSR** 并上报。
- **分享链接族（`v2rayn` / `v2rayng` / `v2rayu`）**：不提供规则模板选项，只输出节点链接。

## 3. 规则模板能力

| 能力 | 含义 | 目标 |
| --- | --- | --- |
| `full` | 能加载 `RULE-SET` 远程规则集，模板原样生效 | mihomo 系（`clashmeta` / `mihomo` / `stash` / `clashverge` / `clashnyanpasu` / `flclash`）、sing-box 系（`singbox` / `hiddify` / `nekobox` / `sfa` / `sfi` / `sfm`）、`shadowrocket` |
| `inline` | 只认内联规则（`DOMAIN-*` / `GEOIP` / `DST-PORT` / `MATCH`），provider 型模板必须降级 | `clash`（经典 Clash） |
| `none` | 根本不提供规则模板选项 | `surge` / `surfboard` / `quantumultx` / `loon` / `v2rayn` / `v2rayng` / `v2rayu` |

`personal` 预设共 39 条规则：32 条 `RULE-SET` + 1 条逻辑规则（`AND`）+ 6 条内联规则（`DOMAIN`、`GEOIP,CN`、3 条 `DST-PORT`、`MATCH`）。

- 在 `full` 客户端上，39 条规则全部保留。
- 在 `clash`（经典 Clash）上，32 条 `RULE-SET` 与 1 条逻辑规则被丢弃（配置里不再出现 `rule-providers`），条数写进文件头 `# Degraded:`。
- 在 `none` 客户端上，请求里的 `rulePreset` 不生效，输出里不含任何模板规则。

## 4. sing-box 规则模板映射

sing-box 系 6 个目标把 Clash 语法的模板翻译成 sing-box 的路由结构：`route.rule_set`（远程 `.srs` 二进制规则集）+ `route.rules`，每个策略组对应一个 `selector` / `urltest` outbound。

规则集来自 [Njryadmin/personal-rules](https://github.com/Njryadmin/personal-rules) 的 `dist/rules/<name>.srs`，经 jsDelivr CDN 分发（实测 HTTP 200）。raw 与 `-cdn` 两个 provider 指向同一个规则集，只保留 jsDelivr 一条，重复规则会被去重。

| Clash 语法 | sing-box 写法 | 说明 |
| --- | --- | --- |
| `RULE-SET,<名称>,<策略>` | `route.rule_set` + `route.rules` 的 `rule_set` | 远程规则集：`type: remote`、`format: binary`、`download_detour: proxy` |
| `DOMAIN,<域名>` | `domain: ["<域名>"]` | 一对一映射 |
| `DOMAIN-SUFFIX,<后缀>` | `domain_suffix: ["<后缀>"]` | 一对一映射 |
| `DOMAIN-KEYWORD,<关键词>` | `domain_keyword: ["<关键词>"]` | 一对一映射 |
| `IP-CIDR,<网段>` | `ip_cidr` / `ip_cidr6` | 按是否含 `:` 选择字段 |
| `SRC-IP-CIDR,<网段>` | `source_ip_cidr` / `source_ip_cidr6` | 按是否含 `:` 选择字段 |
| `DST-PORT,<端口>` | `port` / `port_range` | 单端口与 `1-79` 这类区间都能表达 |
| `SRC-PORT,<端口>` | `source_port` / `source_port_range` | 同上 |
| `PROCESS-NAME,<进程>` | `process_name: ["<进程>"]` | 一对一映射 |
| `NETWORK,tcp\|udp` | `network: ["udp"]` | 仅在条件里使用 |
| `GEOIP,CN,<策略>` | `rule_set: ["cn"]` | sing-box 1.12 起移除了 geoip / geosite 规则，改用规则集 |
| `GEOIP,LAN,<策略>` | ✗ 不支持 | 私有网段需要显式写 route 规则，该规则被丢弃并上报 |
| `AND,((A),(B)),<策略>` | 单条带多个条件的规则 | sing-box 1.11 起移除了 `and` / `or` / `not` 字段；多个条件合并到同一条规则里 |
| `OR,...` | ✗ 不支持 | 无法表达，丢弃并上报 |
| `NOT,...` | ✗ 不支持 | 无法表达，丢弃并上报 |
| `MATCH,<策略>` | `route.final` | 最终出口 |
| 策略组 | 每组一个 `selector` / `urltest` outbound | 组名即 outbound 的 `tag` |

## 5. 显式上报机制

转换器不再静默丢弃节点与规则：每个被跳过（skipped）或降级（degraded）的项目都会被记录，并按输出格式选择承载方式。

| 输出格式 | 承载方式 |
| --- | --- |
| YAML、Surge / Surfboard CONF、Quantumult X 文本片段、Loon、Shadowrocket CONF | 文件头 `#` 注释 |
| Base64 分享链接、sing-box JSON | HTTP 响应头 `X-Laowang-Report` |

Base64 链接与 sing-box JSON 的 schema 是严格的，塞不进未知字段，所以走响应头。响应头的值是 URI 编码后的 JSON，结构为 `{"skipped": {...}, "degraded": {...}, "notes": [...]}`。

文件头注释样例：

```text
# Skipped nodes: TUIC v5 not supported by Surge 1
# Degraded: RULE-SET rules not supported by Clash (classic) 32, logical rules not supported by Clash (classic) 1
```

响应头样例（解码后的 JSON）：

```json
{
  "skipped": { "TUIC v5 not supported by sing-box": 1 },
  "degraded": {},
  "notes": []
}
```

`skipped` 表示客户端根本表达不了这个节点（节点不在输出里）；`degraded` 表示客户端能表达这个节点，但某个特性（传输方式、插件、规则类型）被降级处理。

## 6. Clash / mihomo 的 DNS 与嗅探

### 6.1 生成的字段（mihomo 系：clashmeta / mihomo / clashverge / clashnyanpasu / flclash）

| 字段 | 取值 | 依据 |
| --- | --- | --- |
| `dns.enable` / `ipv6` | `true` / `false` | 与 personal-rules profile 一致 |
| `dns.enhanced-mode` | `fake-ip` | fake-ip 下域名规则才能在 TUN 模式下生效 |
| `dns.fake-ip-filter-mode` | `blacklist` | mihomo 默认值 |
| `dns.fake-ip-filter` | `rule-set:fakeip-filter`、`rule-set:trackers`、`+.lan`、`+.local`、`+.in-addr.arpa` | 来自预设自带的规则集；预设没有这两个规则集时退化为静态清单 |
| `dns.default-nameserver` | `223.5.5.5`、`119.29.29.29` | 只用于解析 DoH 主机名，纯 IP 免引导 |
| `dns.proxy-server-nameserver` | 同上 | 节点主机名的引导解析，避免「先有 DNS 还是先有节点」的循环 |
| `dns.direct-nameserver` | `223.5.5.5`、`119.29.29.29`、`https://doh.pub/dns-query`、`https://dns.alidns.com/dns-query` | 直连出口的解析走国内 DoH |
| `dns.direct-nameserver-follow-policy` | `true` | 让直连流量同样遵守 `nameserver-policy` |
| `dns.nameserver-policy` | 本地域名 + 预设中路由到 DIRECT / REJECT 的规则集 → 国内 DNS | 与预设自身的规则顺序保持一致 |
| `dns.nameserver` | `https://8.8.8.8/dns-query#RULES`、`https://1.1.1.1/dns-query#RULES` | `#RULES` = 按路由规则选代理，DNS 出口与流量出口一致 |
| `dns.use-hosts` / `dns.use-system-hosts` | `true` / `true` | mihomo 默认值（源码 `config.RawDNS` 默认项）；写成 `false` 会让 `hosts` 与系统 hosts 全部失效 |
| `dns.respect-rules` | `false` | 已用 `#RULES` 显式表达，无需全局开关 |
| `dns.fallback` / `dns.fallback-filter` | **不输出** | 源码 `parseDNS` 只有在 `fallback` 非空时才解析 `fallback-filter`，输出空数组属于无效配置 |
| `hosts`（顶层） | `dns.alidns.com` → `223.5.5.5` / `223.6.6.6`；`doh.pub` → `120.53.53.53` / `1.12.12.12` | 把 `direct-nameserver` 的 DoH 端点钉死在权威地址，避免被劫持的解析结果指向采集端 |
| `sniffer.override-destination` | `false` | mihomo 源码 `RawSniffer.OverrideDest` 是普通 bool，省略即 `false`；官方 wiki 文案写「默认为 true」与源码不符 |
| `sniffer.skip-dst-address` | 私有网段 + Telegram DC 网段 | 嗅探内网流量会改写 NAS / 设备发现类连接的目的地址；Telegram DC 无可用 SNI |

Stash / 经典 Clash 走 `clashLegacyDnsConfig()`：保守的 fake-ip + `fallback` / `fallback-filter` 组合，不输出 mihomo 专有键（`fake-ip-filter-mode`、`use-hosts`、`hosts`、`sniffer`）。

### 6.2 与参考模板的差异（及原因）

参考模板（用户提供的 mihomo DNS 分流模板）与本项目生成结果的对齐情况：

| 参考模板 | 本项目 | 说明 |
| --- | --- | --- |
| `use-hosts` / `use-system-hosts` 省略（默认 true） | 显式 `true` | 对齐默认值 |
| `hosts` 钉扎 `dns.alidns.com` / `doh.pub` | 同样钉扎（不含 IPv6，因为 `ipv6: false`） | 对齐；模板里的 `services.googleapis.cn` 别名没有采用，它与 DNS 正确性无关，且会让本应直连的 Google 域名被强制改写 |
| `fake-ip-filter: ['*', rule-set:cn, ...]` | `rule-set:fakeip-filter`、`rule-set:trackers` + 本地域名 | **不抄 `'*'`**：blacklist 模式下 `'*'` 匹配所有域名，等于关掉 fake-ip；参考模板靠后面的 rule-set 兜底，而本项目的规则集来自预设，不能假定存在 |
| `nameserver: tcp://1.1.1.1#默认代理` 等 | `https://8.8.8.8/dns-query#RULES` 等 | 用加密 DoH 代替明文 DNS-over-TCP |
| `nameserver-policy` 的 `'*': system` | 不设 `'*'` | 模板用「system + 逐服务覆盖」，前提是逐服务清单穷举；本项目改为「默认走境外 DoH（经代理），国内规则集单独指到国内 DNS」，覆盖面不依赖穷举 |
| `nameserver-policy` 的逐服务策略（`rule-set:ai`、`rule-set:youtube` …） | 不输出逐服务策略 | 推断：fake-ip 下真实解析发生在建连时，`#RULES` 已让 DNS 走到与流量相同的策略组，逐服务策略在规则集重叠时反而可能引入不一致。**该推断未在真实代理出口上逐域名验证** |
| `sniffer.override-destination: false` | `false` | 对齐 |
| `sniffer.skip-domain`（`Mijia Cloud`、`+.push.apple.com`） | 不输出 | 与订阅者无关的个人条目，不能写进通用生成器 |

### 6.3 规则集缺口

参考模板里引用的规则集名与本项目实际使用的 `personal-rules` 规则集**不是同一套命名**，无法 1:1 抄写：

- 模板的 fake-ip-filter 侧：`cn`、`geolocation-cn`、`microsoft_cn`、`games_cn`、`apple_cn`、`nvidia_cn`、`synology`、`private`、`fakeip_filter`、`connectcheck`、`googlefcm`。
- 模板的 per-service 侧：`douyin`、`ai`、`youtube`、`google`、`telegram`、`github`、`tiktok`、`twitter`、`meta`、`netflix`、`cryptocurrency`。
- `personal-rules/dist/rules/` 实际提供：`ads`、`ads-lite`、`adult`、`ai`、`apple`、`cn`、`cn-lite`、`cnip`、`fakeip-filter`、`games`、`google`、`media`、`microsoft`、`networktest`、`payment`、`private`、`proxy`、`proxy-extra`、`social`、`telegram`、`trackers`。

因此本项目的 DNS 策略**从预设自身的 `rules` 推导**：凡是路由到 DIRECT / REJECT 的 `RULE-SET` 才进 `nameserver-policy` 的国内 DNS，其余交给 `#RULES`。模板中 `geolocation-cn`、`nvidia_cn`、`synology`、`netflix` 等条目在当前规则集里没有对应文件，若后续要复刻模板的逐服务策略，需要先在 personal-rules 里补齐这些规则集。

### 6.4 实测证据

- `mihomo -t`（v1.19.36）对生成的 `personal` 配置校验通过；`hosts` / `sniffer` / `dns` 三段均被接受。
- 用本地文件型 rule-provider 启动真实 mihomo 后查询 DNS：
  - `www.google.com`、`github.com`、`www.baidu.com` → `198.18.0.x`（fake-IP，正常）。
  - `www.cmbchina.com` → `58.33.159.53`（命中 `fakeip-filter`，走国内 DNS 返回真实 CDN 地址）。
  - `test.local` → NXDOMAIN（`+.local` 命中 fake-ip-filter，不下发 fake-IP）。
  - 运行日志无 DNS 报错。
- DoH 端点连通性实测：用 RFC 8484 报文（`content-type: application/dns-message`，查询 `example.com` 的 A/AAAA）向钉扎 IP 发起 POST，`doh.pub` @ `120.53.53.53` / `1.12.12.12` 与 `dns.alidns.com` @ `223.5.5.5` / `223.6.6.6` 均返回 HTTP 200、`rcode=0`、2 条 Answer。
- `#RULES` 生效证据：日志出现 `[TCP] dial 🚀 Proxies (match Match/) mihomo --> 8.8.8.8:443`，即 DoH 查询确实交给了规则引擎并命中 `MATCH` 策略组。
- Telegram 跳过嗅探不影响其分流：`personal-rules/dist/rules/telegram.list` 含 35 条 `IP-CIDR` / `IP-CIDR6` / `IP-ASN`（含 `149.154.160.0/20`、`91.105.192.0/23`、`185.76.151.0/24` 等本次加入 `skip-dst-address` 的网段），因此直连 Telegram DC IP 的连接仍能命中 `RULE-SET,telegram`。
- 兼容性提示：`skip-dst-address` 是较新的 mihomo 字段。若路由器上的内核偏旧而报未知字段，删掉该段即可，其余修正不受影响；`override-destination` 改回 `true` 也只需一行（它只影响纯 IP 连接是否改写目的地址）。

## 7. 规则集格式与开销

### 7.1 personal-rules 发布的格式

| 文件 | 行为 / 格式 | 范围 | 18 个预设集合计体积 |
| --- | --- | --- | --- |
| `<name>.list` | classical / text | 全部 21 集 | 13.40 MB |
| `<name>.yaml` | classical / yaml | 全部 21 集 | 15.45 MB（比 text 大 15%） |
| `<name>.mrs` | domain / mrs | 仅纯域名集：`cn-lite`、`fakeip-filter`、`microsoft`、`networktest`、`trackers` | 这 5 集合计 29.8 KB |
| `<name>.json` | sing-box / source | 全部 21 集 | 11.63 MB |
| `<name>.srs` | sing-box / binary | 全部 21 集 | 2.80 MB |

mihomo 的 `format` 只有 `yaml` / `text` / `mrs` 三种，且 `mrs` 目前只支持 `domain` / `ipcidr` 两种行为（[官方文档](https://wiki.metacubex.one/config/rule-providers/)）。`.json` / `.srs` 是 sing-box 的格式，Clash 侧不可用。

### 7.2 mihomo 内的实测（同一规则集，只换编码；每组 2 个 provider，取 3 次中位）

| 规则集 | text | yaml | mrs |
| --- | --- | --- | --- |
| 基线（不挂规则集） | 工作集 38.5 MB / 私有 67.9 MB / CPU 0.1 s | 同左 | 同左 |
| `cn`（11.5 万域名 + IP / 关键词） | 68.1 MB / 97.3 MB / 0.1 s | 72.6 MB / 101.4 MB / **1.6 s** | 混合集，无 `.mrs` |
| `ads`（25.7 万条） | 124.1 MB / 154.3 MB / 0.3 s | 116.2 MB / 145.8 MB / **3.1 s** | 混合集，无 `.mrs` |
| `networktest` | 39.0 MB / 68.8 MB / 0.1 s | 41.2 MB / 70.8 MB / 0.1 s | 39.1 MB / 69.0 MB / 0.1 s |
| `fakeip-filter` | 39.4 MB / 69.2 MB / 0.1 s | 40.6 MB / 70.2 MB / 0.1 s | 39.1 MB / 68.4 MB / 0.1 s |

结论：

- **`.yaml` 是最差选择**：体积比 `.list` 大 15%、解析 CPU 约为 text 的 10 倍、内存还略高。只在需要 YAML 语法时才值得用。
- **`.mrs` 在可用时最优**：体积最小（下载量最省），匹配方式也从「逐条线性扫描」变成「一次集合查找」（见 7.4 的源码依据）。本表里那几个小集合的解析耗时与 text 同一量级；大集合上 MRS 的 trie 构建反而更费 CPU（见 7.3 的隔离测量：`ads` 单集 +0.84 s vs classical +0.11 s），换来的是更小的下载与更省内存。
- **text（classical）是混合集的唯一选择**，并且不比 yaml 差。

### 7.3 本项目采用的方式

mihomo 系目标（`clashmeta` / `mihomo` / `clashverge` / `clashnyanpasu` / `flclash`）分两类处理规则集。

**纯域名集**（4 个）切成二进制 `.mrs`（`behavior: domain`、`format: mrs`、URL 换成同名 `.mrs`）：

| 规则集 | text | mrs | 体积变化 |
| --- | --- | --- | --- |
| `fakeip-filter` | 17.9 KB | 5.6 KB | -69% |
| `networktest` | 55.0 KB | 15.6 KB | -72% |
| `microsoft` | 21.1 KB | 6.9 KB | -67% |
| `trackers` | 4.2 KB | 1.7 KB | -60% |

**混合集**（域名 + 网段 + 关键词 / 进程规则）用 personal-rules 新发布的拆分产物 `dist/rules/parts/`：域名部分一份 `domain` 行为 MRS，网段按「匹配前解析 / 永不解析」拆成两份 `ipcidr` 行为 MRS，其余条目留在 classical 文本。几个 part 用**同一个 target**，所以「命中整集」与「命中任一 part」的路由结果一致：

| 规则集 | classical `.list` | 拆分后合计 | 体积变化 |
| --- | --- | --- | --- |
| `ads` | 9.17 MB | 2.38 MB | -74% |
| `cn` | 3.21 MB | 567 KB | -82% |
| `proxy` | 230 KB | 60 KB | -74% |
| `media` | 73 KB | 16.9 KB | -77% |
| `cnip` | 517 KB | 119 KB | -77% |

拆分产物的语义对应（**实测确认**，详见 7.5）：

| part | 行为 | 来源条目 | 生成的 RULE-SET |
| --- | --- | --- | --- |
| `<name>.domain.mrs` | `domain` | `DOMAIN,x` → `x`；`DOMAIN-SUFFIX,x` → `+.x` | `RULE-SET,<name>-domain,<target>` |
| `<name>.ipcidr.mrs` | `ipcidr` | 不带 `no-resolve` 的 `IP-CIDR` / `IP-CIDR6` | `RULE-SET,<name>-ipcidr,<target>` |
| `<name>.ipcidr-nr.mrs` | `ipcidr` | 带 `no-resolve` 的 `IP-CIDR` / `IP-CIDR6` | `RULE-SET,<name>-ipcidr-nr,<target>,no-resolve` |
| `<name>.rest.list` | `classical` | `DOMAIN-KEYWORD` / `IP-ASN` / `PROCESS-NAME` / `GEOIP` 与 MRS 不接受的域名 | `RULE-SET,<name>-rest,<target>` |

Shadowrocket 仍读 `.list`、sing-box 仍读 `.srs`、Stash 与经典 Clash 保持 classical text。

同配置 A/B（整份 `personal` 预设的 mihomo 配置，两组各跑 5 次取中位；唯一变量是「拆分的 5 个集合用二进制」还是「整集 classical 文本」）：

| 方案 | 工作集 | 私有内存 | 启动 | 载入 CPU |
| --- | --- | --- | --- | --- |
| 整集 classical（拆分前） | 113.8 MB | 145.8 MB | 115 ms | 0.62 s |
| 拆分产物（拆分后） | **67.6 MB** | **100.4 MB** | 115 ms | 1.00 s |

即内存降约 31%（工作集 -41%），启动时间不变，代价是载入 CPU 多约 0.4 s——MRS 的 domain 集合是 succinct trie，构建它比逐条解析等量的 classical 文本更费 CPU（隔离测量 `ads` 单集：MRS +0.84 s vs classical +0.11 s）。

⚠️ **单次测量波动很大**：同一份配置的 5 次运行里工作集落在 98~119 MB（classical）与 65~78 MB（拆分）之间，3 次取中位会得出相反结论；比较必须多次取中位。

⚠️ **两个前提**：一是规则集是**惰性加载**的——配置里没有 `nameserver-policy` 时 mihomo 根本不载入规则集（两种方案都是 25.8 MB / 61 MB），所以这个对比只对带 DNS 策略的配置成立，而生成器给 mihomo 系目标始终带 `nameserver-policy`；二是上表的体积是**每一份源**的量，每个客户端会同时挂 raw 与 jsDelivr 两个 provider，实际下载量是两份（拆分后 7.2 MB，拆分前 29.7 MB）。

### 7.4 为什么 `.mrs` 的匹配更省（mihomo 源码依据）

| 行为 | 源码 | 匹配方式 |
| --- | --- | --- |
| `domain`（MRS） | `rules/provider/domain_strategy.go` | `domainStrategy` 持有 `*trie.DomainSet`，匹配是 `d.domainSet.Has(domain)` —— **一次集合查找** |
| `classical`（text / yaml） | `rules/provider/classical_strategy.go` | `classicalStrategy` 持有 `[]C.Rule`，匹配是 `for _, rule := range c.rules { rule.Match(...) }` —— **逐条线性扫描** |
| `ipcidr`（MRS） | `rules/provider/ipcidr_strategy.go` | 匹配前**无条件**调用 `helper.ResolveIP()` 解析目的 IP，再做网段包含判断 |

`ipcidr` 的这一条决定了拆分必须区分两种网段：`rules/provider/rule_set.go` 里只有当 RULE-SET 带 `no-resolve` 时才会把 `helper.ResolveIP` 置空，因此 classical 的 `IP-CIDR,…,no-resolve` 规则必须单独成一份并配 `no-resolve` 的 RULE-SET，否则语义从「只看已知 IP」变成「解析后比对」。

`fakeip-filter` 有 546 条域名、`trackers` 115 条，这两个规则集在 fake-ip 模式下**每次 DNS 查询都要过一遍**；用 classical 时每次查询最多要跑 546 次规则判断，用 MRS 则是一次集合查找。这是选 MRS 的主要理由。

#### `no-resolve` 的实测（拆分方案的正确性前提）

`ipcidr` 行为在源码里会无条件解析目的 IP，因此「带 `no-resolve` 的 IP 规则」必须单独成一份并配 `no-resolve` 的 RULE-SET。实测（本机 mihomo，两个内容相同的 ipcidr 规则集，只有 RULE-SET 参数不同）：

```yaml
hosts: { "probe.test": "127.0.0.1" }   # 或用真实域名
rule-providers:
  pfx_a: { type: file, behavior: ipcidr, format: mrs, path: './a.mrs' }
  pfx_b: { type: file, behavior: ipcidr, format: mrs, path: './b.mrs' }
rules:
  - RULE-SET,pfx_a,REJECT,no-resolve
  - RULE-SET,pfx_b,REJECT
  - MATCH,DIRECT
```

- 请求 `dns.google`（解析到 `8.8.8.8`，在网段集内）→ 日志 `match RuleSet(pfx_b) using REJECT`：带 `no-resolve` 的规则**没有**触发解析，因此没命中；不带的那条照常解析并命中 ✓
- 请求 `one.one.one.one`（解析到 `1.1.1.1`，不在集内）→ `match Match using DIRECT` ✓ 无误命中

补充：如果目标地址在匹配前就已知（例如顶层 `hosts` 映射、或系统解析器已经解析过 `localhost`），带 `no-resolve` 的规则同样会命中——因为它只承诺「不主动触发解析」，classical 的 `IP-CIDR,…,no-resolve` 也是这个行为。

### 7.5 上游更新与后续可做的事

上游 [DustinWin/ruleset_geodata](https://github.com/DustinWin/ruleset_geodata/releases/tag/mihomo-ruleset) 现在同时发布 `.list` 与 `.mrs`（`cn.list` 1.58 MB → `cn.mrs` 519 KB，`ads.list` 2.21 MB → `ads.mrs` 894 KB）。它能整集转 MRS，是因为它的 `cn` / `ads` 列表是**纯域名**（0 条 IP 规则）；而 personal-rules 的同名集合是多源合并结果，含 IP / 关键词 / 进程规则。

personal-rules 侧已经按「拆成 domain / ipcidr / ipcidr-nr / rest」发布拆分产物（`dist/rules/parts/`），本项目在 mihomo 系目标上引用它们。

### 7.5 拆分产物的转换要点（实测结论，含一个会静默失效的坑）

- ⚠️ **`mihomo convert-ruleset domain text` 不会解析 classical 语法**：`DOMAIN-SUFFIX,x` / `DOMAIN,x` / `DOMAIN-KEYWORD,k` 会被**当成字面域名**存进 MRS（导出回来原样还是 `domain-suffix,x`），规则集因此匹配不到任何真实域名。domain 行为的文本语法只有两种键：精确域 `x` 与后缀域 `+.x`——`DOMAIN-SUFFIX,x` 必须写成 `+.x`（等价于 classical 的「x 本身 + 所有子域」），`DOMAIN,x` 写成 `x`。
- **`DOMAIN-KEYWORD` 没有 MRS 对应物**：MRS 的 domain 集合只有精确域与后缀域两类键，子串匹配无法表达，只能留在 classical 部分。
- **`ipcidr` 行为要求源文件是裸 CIDR**（每行一个网段），不能带 `IP-CIDR,` 前缀，否则报 `invalid Ipcidr`；`IP-ASN` 需要先用 `config/asn-prefixes.json` 展开。
- ⚠️ **`ipcidr` 行为默认会解析目的 IP**：mihomo 的 `ipcidrStrategy.Match()` 无条件调用 `helper.ResolveIP()`，只有 RULE-SET 带 `no-resolve` 时才置空（`rules/provider/rule_set.go`）。所以 classical 的 `IP-CIDR,…,no-resolve` 必须单独成一份并配 `no-resolve` 的 RULE-SET，否则语义会从「只看已知 IP」变成「解析后比对」。
- **非法域名会让转换器直接 panic**：`mihomo convert-ruleset` 遇到结尾带点、空标签、通配符位置不对的域名会崩（`ValidAndSplitDomain` 拒绝）。`DOMAIN-SUFFIX,a*.x.com` 这类条目必须提前挡掉、退回 classical。
- **条目数必须守恒**：四个 part 的条目数之和恒等于 `.list` 的条目数；表达不了的条目退回 `rest.list`，不静默丢弃。生成侧用「mihomo 导出回读 + 集合比对」自检（`make_formats.py --check`）。
- **`DumpMrs` 会把精确域与后缀域合并**：同一个 `x` 同时有 `DOMAIN,x` 与 `DOMAIN-SUFFIX,x` 时，导出只剩一条 `+.x`（语义仍是两者的并集），所以比对要按「覆盖」而不是「集合相等」。

## 8. 证据分级

| 家族 | 证据来源 | 级别 |
| --- | --- | --- |
| mihomo / Clash.Meta | [wiki.metacubex.one/config/proxies/](https://wiki.metacubex.one/config/proxies/) | 有官方文档 |
| sing-box | [sing-box.sagernet.org/configuration/outbound/](https://sing-box.sagernet.org/configuration/outbound/) 与 [outbound/snell/](https://sing-box.sagernet.org/configuration/outbound/snell/) | 有官方文档 |
| Stash | [stash.wiki/config/rule-providers/](https://stash.wiki/config/rule-providers/) | 有官方文档 |
| Shadowrocket | [GMOogway/shadowrocket-rules 文档](https://github.com/GMOogway/shadowrocket-rules/blob/master/docs/01.shadowrocket_configure.md) | 有公开文档（非厂商官方） |
| Surge、Surfboard、Quantumult X、Loon、经典 Clash、v2rayU | 官方手册抓不到（Surge 手册 URL 返回 404，Surfboard / Quantumult X / Loon 的 wiki 是 JS 渲染或内容极简） | **未取得官方逐项文档** |

未取得官方逐项文档的家族，其能力表**依据现有实现与客户端公开的协议列表推断**，不是官方逐项确认的事实。

真机验证情况：

- iOS 上的 Shadowrocket、Quantumult X、Loon **没有在真机上验证过**，相关输出依据手册与社区配置样本推断。
- sing-box 生成的配置已用官方 `sing-box check`（v1.14.11）校验通过，但**没有在真实客户端里跑过**。
- mihomo 系生成的 YAML 已通过 mihomo 内核 `-t` 校验（含 `personal` 模板），并已在本机用真实 mihomo 进程验证 DNS 分层行为（fake-IP、国内 DNS、`+.local`），详见 6.4；**代理出口下的逐域名分流仍未在路由器真机上验证**。

## 9. 已知限制与待办

- **Surge 的 TUIC v5**：Surge 只支持 TUIC v4（token），v5 节点会被跳过。是否可以用别的字段表达 v5，待拿到官方手册后确认。
- **Shadowrocket 的 SSR 本地语法**：官方文档的 `[Proxy]` 本地语法没有 SSR；分享链接模式包含 SSR，CONF 模板模式跳过并上报。等官方补上本地语法后再补齐。
- **经典 Clash 的规则模板**：`personal` 预设的 32 条 `RULE-SET` 与 1 条逻辑规则在 `clash` 上被丢弃，目前只写进 `# Degraded:` 计数，没有等价的内联替代。
- **sing-box 的 `OR` / `NOT` 规则**：sing-box 1.11 移除了逻辑字段，这两类规则无法表达，只能丢弃并上报。
- **参考模板的逐服务 DNS 策略未落地**：`nameserver-policy` 的 per-service 策略需要 personal-rules 补齐 `geolocation-cn`、`nvidia_cn`、`synology`、`netflix`、`tiktok`、`twitter`、`meta`、`cryptocurrency`、`github`、`douyin`、`connectcheck`、`googlefcm` 等规则集；当前策略从预设自身的 `rules` 推导（详见 6.3）。
- **`.mrs` 规则集清单是写死的**：`CLASH_MRS_RULESETS`（`fakeip-filter` / `trackers` / `networktest` / `microsoft`）对应 personal-rules 当前发布的 4 个纯域名 `.mrs`。若上游哪天不再发布某个 `.mrs`，对应 URL 会 404、该规则集加载失败；届时把清单里的名字去掉即可退回 classical text。切换条件还要求 URL 以 `.list` 结尾，因此自定义模板里同名但指向别的文件的 provider 不会被误改。
- **拆分产物依赖上游的 `dist/rules/parts/`**：预设里的 `clashRuleSets` 由 `scripts/build-personal-preset.mjs` 在 personal-rules 检出目录里探测 `parts/*.mrs` 是否存在后写入；上游没发布对应 part 时，转换器会退回整集 classical provider（不会生成指向 404 的 URL）。上游改了 part 的命名或行为，需要重跑该脚本重新生成 `server/presets/personal.json`。
- **各客户端真机验证**：Surge / Surfboard / Quantumult X / Loon / Shadowrocket / sing-box 系客户端都还没在真机上跑过完整配置，后续应逐个客户端导入验证。
