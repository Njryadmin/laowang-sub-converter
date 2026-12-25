# Changelog

All notable changes to this project are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.6.0] - 2026-12-26

Protocol capability alignment, rule-preset consolidation and explicit
conversion reports.

### Added

- Rule-template support for the six sing-box-family targets (`singbox`,
  `hiddify`, `nekobox`, `sfa`, `sfi`, `sfm`): a Clash-syntax preset is
  translated into sing-box `route.rules` plus `route.rule_set` (remote
  binary `.srs` rule-sets published by Njryadmin/personal-rules and served
  through jsDelivr), with one selector / urltest outbound per policy group.
- sing-box snell outbound support, following the official documentation
  (https://sing-box.sagernet.org/configuration/outbound/snell/). Only Snell
  v4 and v6 are accepted; any other version, or an obfuscation mode the
  client cannot express, is skipped and reported.
- `docs/protocol-support.md`: the support matrix for 21 targets x protocols x
  families, the sing-box rule-mapping table, the report format and the
  evidence grading per family.
- Mixed rule-sets are now served from the split artefacts of
  Njryadmin/personal-rules (`dist/rules/parts/`) for the mihomo family: the
  domains become a `domain` behaviour MRS, the ranges are split into an
  `ipcidr` MRS that resolves the destination before matching and one that
  never resolves (the classical `IP-CIDR,…,no-resolve` entries, wired to a
  `no-resolve` RULE-SET), and everything else stays classical text. Every
  part carries the target of the original rule-set, so the routing result
  does not change. The rule-sets a client downloads shrink from 14.8 MB to
  3.6 MB (-76%); measured on the full `personal` config (5 runs, median),
  the working set drops from 113.8 MB to 67.6 MB and the private memory from
  145.8 MB to 100.4 MB, while loading the succinct tries costs about 0.4 s
  more CPU.

### Changed

- Built-in rule presets reduced from six to one. The five inline presets
  `basic`, `standard`, `developer`, `gaming` and `streaming` were removed
  from `server/utils/rules.js`; only `personal` remains (bundled as
  `server/presets/personal.json`, generated from Njryadmin/personal-rules).
  `/api/rules/presets` now returns `personal` plus the custom presets a user
  mounts through `${DATA_DIR}/rules.json`.
- Protocol capability model centralised in `shared/protocols.js` (family
  profiles: mihomo, clash, singbox, surge, surfboard, quantumultx, loon,
  shadowrocket, share). `shared/targets.js` derives each target's declared
  node types and its rule-template capability flag (`full` / `inline` /
  `none`) from the family, so the 21 targets can no longer drift apart from
  what the converters actually emit.
- Silent drops replaced by explicit reports. A node the client cannot
  express at all is *skipped*, a node or rule that lost a feature is
  *degraded*, and both are now reported instead of being discarded. YAML,
  Surge, Surfboard, Quantumult X, Loon and Shadowrocket carry the report in
  `#` comments in the file header (`# Skipped nodes:` / `# Degraded:`);
  Base64 share links and sing-box JSON carry it in the `X-Laowang-Report`
  HTTP response header (URI-encoded JSON), because their schemas reject
  unknown fields.
- Classic Clash (`clash`) rule templates degraded to inline rules. It has no
  rule-provider support, so the 32 `RULE-SET` rules and the 1 logical rule
  of the `personal` preset are dropped, the counts are written to the
  `# Degraded:` header and `rule-providers` no longer appears in the config.
- `README.md` / `README_EN.md` updated for the new preset count, the
  sing-box rule-template support and the reporting mechanism, and now link
  to `docs/protocol-support.md`.
- Clash / mihomo DNS block corrected against the mihomo official documentation
  and the reference profile template:
  - `dns.use-hosts` and `dns.use-system-hosts` changed from `false` to `true`
    (mihomo's own defaults). With `use-hosts: false` the top-level `hosts`
    block was silently ignored.
  - A top-level `hosts` block now pins the DoH endpoints used by
    `direct-nameserver` (`dns.alidns.com`, `doh.pub`) to their authoritative
    addresses, so a hijacked DNS answer can no longer redirect the encrypted
    DNS path.
  - The empty `fallback: []` and its `fallback-filter` were removed: mihomo
    only parses `fallback-filter` when at least one fallback server exists
    (`config.parseDNS`), so both were dead configuration.
- Clash / mihomo sniffer corrected: `override-destination` changed from `true`
  to `false` (mihomo's `RawSniffer.OverrideDest` is a plain bool, so an
  omitted key means `false`; the official wiki text claiming `true` as the
  default contradicts the source), and `skip-dst-address` now skips the
  private ranges plus the Telegram DC ranges so sniffing cannot rewrite the
  destination of LAN services.
- The mihomo-family targets now load the binary `.mrs` rule-sets for the four
  pure-domain sets (`fakeip-filter`, `trackers`, `networktest`, `microsoft`),
  which personal-rules publishes next to the classical text. The download
  shrinks by 60%–72% (`fakeip-filter` 17.9 KB → 5.6 KB, `networktest`
  55.0 KB → 15.6 KB, `microsoft` 21.1 KB → 6.9 KB, `trackers` 4.2 KB →
  1.7 KB) and the lookup becomes a trie hit instead of a classical rule scan,
  which matters for `fakeip-filter` because it runs on every DNS query. The
  mixed sets keep the classical text, Shadowrocket keeps reading `.list`,
  sing-box keeps reading `.srs`, and Stash / classic Clash are unchanged.
- `docs/protocol-support.md` gained a section on the generated DNS / sniffer
  configuration, the differences against the reference template, the
  rule-set gap between the template and `personal-rules`, and the measured
  behaviour of the real mihomo process.

### Notes for existing deployments

- If a conversion request names one of the removed presets (`basic`,
  `standard`, `developer`, `gaming`, `streaming`), switch it to `personal` —
  the only built-in preset — or mount your own template at
  `${DATA_DIR}/rules.json`. An unknown preset id falls back to `personal`.
- Clients that cannot consume the `personal` preset keep working: `clash`
  receives the degraded inline variant, and the clients without
  rule-template support (`surge`, `surfboard`, `quantumultx`, `loon`,
  `v2rayn`, `v2rayng`, `v2rayu`) are unaffected.

## [1.0.0] - 2026-11-24

First tagged release. The code in this release is the state of `main` as of
2026-11-24, plus the security hardening listed below.

### Added

- Global basic rate limiting, hand-written with no new dependencies
  (defaults: 300 requests per IP per 60-second window, `429` with a
  `Retry-After` header; tunable with `RATE_LIMIT_WINDOW_MS` /
  `RATE_LIMIT_MAX`, `RATE_LIMIT_MAX=0` disables it).
- Optional admin authentication for short link management: when
  `ADMIN_TOKEN` is set, creating, listing and deleting short links require
  the token via the `X-Admin-Token` header or the `?token=` query
  parameter. When it is not set, management stays unauthenticated as
  before and the server logs a warning at startup.
- Admin-token field on the web console's short link page (kept only in
  the browser's sessionStorage, sent as the `X-Admin-Token` header).
- `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md` and GitHub Issue
  templates for bug reports and feature requests.

### Changed

- Node health check: a single request now tests at most 100 nodes
  (was 500); `timeout` is clamped to 250–10000 ms (was 250–30000 ms)
  and `concurrent` to 1–10 (was 1–20).
- `README.md` / `README_EN.md`: corrected the deployment story — this
  project does **not** support Vercel one-click deploy (no `vercel.json`,
  no Deploy button); it needs a long-running Node.js service with a
  writable data directory. The old repository description claiming
  "Vercel one-click deploy" is wrong and must be removed from the
  repository description on the GitHub website (it is not stored in the
  code). Added a Security section documenting rate limiting and the
  optional admin token.
- `README_EN.md` expanded to match the Chinese README on the key parts:
  screenshots, protocol / client tables, deployment, environment
  variables, API, FAQ and Security.

### Notes for existing deployments

- If you set `ADMIN_TOKEN`, update any scripts that create, list or
  delete short links to send the token, and enter it in the web
  console's short link page. The short link redirect itself
  (`GET /s/:code`) never requires a token.
- Health checks of subscriptions with more than 100 nodes now return
  only the first 100 results; split larger subscriptions into batches.

[1.6.0]: https://github.com/Njryadmin/laowang-sub-converter/releases/tag/v1.6.0
[1.0.0]: https://github.com/tony-wang1990/laowang-sub-converter/releases/tag/v1.0.0
