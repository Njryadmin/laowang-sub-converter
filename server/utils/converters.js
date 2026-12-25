import yaml from 'js-yaml'
import { applyRulePreset, filterPresetNodes, resolveRulePreset, DEFAULT_RULE_PRESET } from './rules.js'
import { base64 } from './parsers.js'
import {
    BASE64_TARGETS,
    SING_BOX_TARGETS,
    YAML_TARGETS,
    normalizeTarget,
    supportedNodeTypesForTarget
} from './targets.js'
import { getTargetDefinition } from '../../shared/targets.js'
import {
    familySupportsSsPlugin,
    familySupportsTransport,
    familySupportsTuic
} from '../../shared/protocols.js'
import { createReport, degradeNode, addNote, reportHeaderLines, skipNode } from './report.js'
import { buildSingBoxRulePlan } from './singbox-rules.js'

export function convertToTarget(nodes, target, options = {}) {
    return convertToTargetDetailed(nodes, target, options).content
}

// Same conversion as `convertToTarget`, but it also returns the report of
// everything the target client could not express: nodes that had to be
// skipped, features that had to be degraded and the notes about them.
// The report is rendered as `#` comment lines in the header of the formats
// that allow comments and as an HTTP response header for the ones that do
// not (Base64 share links, sing-box JSON).
export function convertToTargetDetailed(nodes, target, options = {}) {
    const normalized = normalizeTarget(target)
    const report = createReport()
    const compatibleNodes = prepareNodes(nodes, normalized, report)
    if (!compatibleNodes.length) return { content: '', report }
    const safeOptions = {
        udp: options.udp !== false,
        skipCert: options.skipCert === true,
        rulePreset: typeof options.rulePreset === 'string' ? options.rulePreset.trim() : ''
    }

    let content = ''
    if (YAML_TARGETS.has(normalized)) content = convertToClash(compatibleNodes, safeOptions, normalized, report)
    else if (normalized === 'surge' || normalized === 'surfboard') content = convertToSurge(compatibleNodes, safeOptions, normalized, report)
    else if (normalized === 'quantumultx') content = convertToQuantumultX(compatibleNodes, safeOptions, report)
    else if (normalized === 'loon') content = convertToLoon(compatibleNodes, safeOptions, report)
    // Shadowrocket keeps Base64 share links by default; when a rule preset is
    // requested it switches to a Surge-compatible CONF profile (proxies,
    // policy groups and rules in one file).
    else if (normalized === 'shadowrocket' && safeOptions.rulePreset) content = convertToShadowrocket(compatibleNodes, safeOptions, report)
    else if (BASE64_TARGETS.has(normalized)) content = convertToBase64(compatibleNodes, report)
    else if (SING_BOX_TARGETS.has(normalized)) content = convertToSingBox(compatibleNodes, safeOptions, report)
    return { content, report }
}

function convertToClash(nodes, options, target, report) {
    const resolved = resolveRulePreset(options.rulePreset)
    const presetId = resolved.id || DEFAULT_RULE_PRESET
    if (resolved.fallback) {
        addNote(report, `unknown rule preset "${resolved.requested}", using "${presetId}"`)
    }
    const keptNodes = filterPresetNodes(nodes, presetId)
    const proxies = keptNodes.map(node => toClashProxy(node, options, target, report)).filter(Boolean)
    if (!proxies.length) return ''
    const names = proxies.map(proxy => proxy.name)
    const applied = applyRulePreset(names, presetId)
    let rules = applied.rules
    let ruleProviders = applied.ruleProviders
    const definition = getTargetDefinition(target)
    if (definition && definition.ruleTemplates === 'inline') {
        // Classic Clash understands inline rules only. The RULE-SET rules of
        // the personal preset point at remote rule-providers, which classic
        // Clash cannot load, and the logical rules (AND / OR / NOT) are a
        // Clash.Meta feature as well, so both are dropped with an explicit
        // report instead of producing a config the client would reject.
        const droppedRuleSets = rules.filter(rule => /^RULE-SET\s*,/i.test(rule))
        const droppedLogical = rules.filter(rule => /^(?:AND|OR|NOT)\s*,/i.test(rule))
        if (droppedRuleSets.length) {
            degradeNode(report, `RULE-SET rules not supported by ${definition.name} (classic)`, droppedRuleSets.length)
        }
        if (droppedLogical.length) {
            degradeNode(report, `logical rules not supported by ${definition.name} (classic)`, droppedLogical.length)
        }
        rules = rules.filter(rule => !/^RULE-SET\s*,/i.test(rule) && !/^(?:AND|OR|NOT)\s*,/i.test(rule))
        ruleProviders = undefined
    }
    const proxyGroups = applied.proxyGroups
    const sniffer = clashSnifferConfig(target)
    const hosts = clashHostsConfig(target)
    // mihomo family: mixed rule-sets are served from the smaller binary
    // parts of personal-rules instead of the classical `.list`.
    const split = clashSplitRuleSets(target, rules, ruleProviders, applied.clashRuleSets)
    rules = split.rules
    ruleProviders = split.providers
    const providers = clashMihomoRuleProviders(target, ruleProviders)
    const config = {
        ...(hosts ? { hosts } : {}),
        ...(sniffer ? { sniffer } : {}),
        dns: clashDnsConfig(target, rules, providers, proxyGroups),
        proxies,
        'proxy-groups': proxyGroups
    }
    if (providers) config['rule-providers'] = providers
    config.rules = rules

    return [
        '# Generated by LaoWang Sub Converter',
        `# Nodes: ${proxies.length}`,
        `# Target: ${target}`,
        `# Rule preset: ${presetId}`,
        ...reportHeaderLines(report),
        `# Generated: ${new Date().toISOString()}`,
        '',
        yaml.dump(config, {
            lineWidth: -1,
            noRefs: true,
            sortKeys: false
        })
    ].join('\n')
}

// DNS + sniffer for YAML (Clash family) targets.
//
// mihomo-family targets follow the DNS pipeline from the community guide
// "Clash Meta DNS 分流" (linux.do/t/topic/2013293):
//   nameserver-policy  → domains routed to DIRECT/REJECT by the preset's own
//                        rule-sets (plus private/local domains) resolve through
//                        domestic DNS only;
//   nameserver         → everything else (i.e. proxied foreign domains) uses
//                        DoH carried through the proxy via `#RULES`;
//   fallback           → disabled; the policy layer already keeps poisoned
//                        answers out of the pipeline;
//   direct-nameserver  → re-resolves DIRECT connections (fake-ip has no real
//                        address) and follows the policy layer;
//   proxy-server-nameserver / default-nameserver → bootstrap the chicken-and-egg
//                        lookups for node hostnames and DoH hostnames.
// The sniffer restores domain names from TLS / HTTP / QUIC handshakes, which is
// what keeps the preset's domain rule-sets effective under fake-ip and TUN.
// Stash and classic Clash cannot parse the mihomo-only keys, so they keep the
// conservative fake-ip + fallback-filter block.
const CLASH_MIHOMO_TARGETS = new Set(['clashmeta', 'mihomo', 'clashverge', 'clashnyanpasu', 'flclash'])
const CLASH_LOCAL_DOMAINS = ['+.lan', '+.local', '+.in-addr.arpa']
const CLASH_DOMESTIC_DNS = [
    '223.5.5.5',
    '119.29.29.29',
    'https://doh.pub/dns-query',
    'https://dns.alidns.com/dns-query'
]
const CLASH_BOOTSTRAP_DNS = ['223.5.5.5', '119.29.29.29']
// Foreign resolvers. `#RULES` means "send the query through the proxy the
// routing rules pick for this domain", so the DNS answer comes from the same
// exit IP as the traffic it belongs to. Reasoning (not measured on a real
// proxy exit): under fake-ip the real resolution happens when the outbound
// connection is created, so a per-service policy (`#<group>`) should pick the
// very same group and is therefore not emitted.
const CLASH_PROXY_DNS = ['https://8.8.8.8/dns-query#RULES', 'https://1.1.1.1/dns-query#RULES']
// The DoH resolvers of `direct-nameserver` are hostnames, so their own
// resolution must not depend on a hijackable DNS answer: they are pinned in
// the top-level `hosts` block (mirrors the reference template).
const CLASH_BOOTSTRAP_HOSTS = {
    'dns.alidns.com': ['223.5.5.5', '223.6.6.6'],
    'doh.pub': ['120.53.53.53', '1.12.12.12']
}
// Sniffing LAN traffic can rewrite the destination of local services (NAS
// panels, device discovery), so private ranges are skipped. Telegram's own DC
// ranges are skipped as well: they carry no usable SNI, so sniffing them only
// produces noise (mirrors the reference profile template).
const CLASH_SNIFF_SKIP_DST = [
    '127.0.0.0/8',
    '10.0.0.0/8',
    '172.16.0.0/12',
    '192.168.0.0/16',
    '100.64.0.0/10',
    '169.254.0.0/16',
    '::1/128',
    'fc00::/7',
    'fe80::/10',
    '91.105.192.0/23',
    '91.108.4.0/22',
    '91.108.8.0/21',
    '91.108.16.0/21',
    '91.108.56.0/22',
    '95.161.64.0/20',
    '149.154.160.0/20',
    '185.76.151.0/24',
    '194.221.250.50/32',
    '2001:67c:4e0::/44',
    '2001:b28:f230::/44',
    '2a0a:f280::/29'
]
// Used when the preset has no fakeip-filter / trackers rule-sets (built-in presets).
const CLASH_STATIC_FAKE_IP_FILTER = [
    '*.lan',
    '*.local',
    '*.arpa',
    'time.*.com',
    'ntp.*.com',
    '+.market.xiaomi.com',
    'localhost.ptlogin2.qq.com',
    '*.msftncsi.com',
    'www.msftconnecttest.com'
]
// fake-ip-filter rule-sets shipped by the personal preset (mirrors
// personal-rules profile.yaml: fake-ip-filter: rule-set:fakeip-filter, ...).
const CLASH_FAKE_IP_RULESETS = ['fakeip-filter', 'trackers']
// Legacy (Stash / classic Clash) conservative DNS block.
const CLASH_DNS_FAKE_IP_FILTER = ['*.lan', '*.local', 'localhost.ptlogin2.qq.com']
const CLASH_DNS_DEFAULT_NAMESERVER = ['223.5.5.5', '119.29.29.29']
const CLASH_DNS_NAMESERVER = ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query']
const CLASH_DNS_FALLBACK = ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query']
const CLASH_DNS_FALLBACK_FILTER = { geoip: true, 'geoip-code': 'CN', ipcidr: ['240.0.0.0/4'] }

function clashSnifferConfig(target) {
    if (!CLASH_MIHOMO_TARGETS.has(target)) return null
    return {
        enable: true,
        'force-dns-mapping': true,
        'parse-pure-ip': true,
        // mihomo's own default (config.parseSniffer: RawSniffer.OverrideDest is
        // a plain bool, so an omitted key means false). The sniffed domain is
        // still used for rule matching, it just does not rewrite the
        // destination address of the connection.
        'override-destination': false,
        sniff: {
            HTTP: { ports: [80, '8080-8880'] },
            TLS: { ports: [443, 8443] },
            QUIC: { ports: [443, 8443] }
        },
        'skip-dst-address': [...CLASH_SNIFF_SKIP_DST]
    }
}

function clashFakeIpFilter(providers) {
    if (providers && CLASH_FAKE_IP_RULESETS.every(name => providers[name])) {
        return [...CLASH_FAKE_IP_RULESETS.map(name => `rule-set:${name}`), ...CLASH_LOCAL_DOMAINS]
    }
    return [...CLASH_STATIC_FAKE_IP_FILTER]
}

// Built-in presets route domestic traffic to a group (e.g. "🎯 全球直连" with
// DIRECT, "🛑 广告拦截" with REJECT) instead of a literal DIRECT policy.
// Collect every group whose whole membership resolves to DIRECT / REJECT.
function clashDirectGroups(groups) {
    const direct = new Set()
    const list = Array.isArray(groups) ? groups : []
    let changed = true
    while (changed) {
        changed = false
        for (const group of list) {
            const name = group && group.name
            if (!name || direct.has(name)) continue
            const members = Array.isArray(group.proxies) ? group.proxies : []
            if (!members.length) continue
            const isDirect = members.every(member =>
                member === 'DIRECT' || member === 'REJECT' || direct.has(member)
            )
            if (!isDirect) continue
            direct.add(name)
            changed = true
        }
    }
    return direct
}

// nameserver-policy keys are derived from the preset's real routing rules:
// - presets with rule-providers (e.g. personal): every rule-set routed to
//   DIRECT or REJECT resolves through domestic DNS, so mainland sites keep
//   their local CDN answers and blocked lookups never reach foreign DNS;
// - presets without rule-providers: DOMAIN and DOMAIN-SUFFIX rules routed
//   to DIRECT / REJECT (or to a group that resolves to DIRECT / REJECT) become
//   matching domain wildcards.
function clashNameserverPolicy(rules, providers, groups) {
    const domestic = [...CLASH_DOMESTIC_DNS]
    const policy = {}
    for (const domain of CLASH_LOCAL_DOMAINS) policy[domain] = domestic
    const directGroups = clashDirectGroups(groups)
    const isDirectAction = action =>
        action === 'DIRECT' || action === 'REJECT' || directGroups.has(action)
    const list = Array.isArray(rules) ? rules : []
    if (providers) {
        for (const rule of list) {
            const parts = String(rule).split(',')
            if (parts[0].trim().toUpperCase() !== 'RULE-SET') continue
            const name = (parts[1] || '').trim()
            const action = (parts[2] || '').trim()
            if (!name || !providers[name]) continue
            // A provider with the ipcidr behaviour holds only addresses, so it
            // cannot take part in a domain based DNS policy; mihomo rejects it.
            if (providers[name].behavior === 'ipcidr') continue
            if (!isDirectAction(action)) continue
            policy[`rule-set:${name}`] = domestic
        }
    } else {
        for (const rule of list) {
            const parts = String(rule).split(',')
            const type = parts[0].trim().toUpperCase()
            const value = (parts[1] || '').trim()
            const action = (parts[2] || '').trim()
            if (!value || !isDirectAction(action)) continue
            if (type === 'DOMAIN-SUFFIX') policy[`+.${value}`] = domestic
            else if (type === 'DOMAIN') policy[value] = domestic
        }
    }
    return policy
}

// personal-rules publishes a binary `.mrs` (domain behaviour) next to the
// classical text for the pure-domain rule-sets. mihomo parses the binary
// directly: the download is about three times smaller, the load is cheaper
// and the lookup is a trie hit instead of a classical rule scan. That matters
// most for the DNS-only sets, because `fake-ip-filter` is consulted on every
// single query. Mixed rule-sets (IP / keyword / process rules) have no
// `.mrs` counterpart and keep the classical text format.
const CLASH_MRS_RULESETS = new Set(['fakeip-filter', 'trackers', 'networktest', 'microsoft'])

// Switch the pure-domain rule-sets to the binary `.mrs` for the mihomo family
// only. The other clients keep the classical text: Shadowrocket reads the
// `.list` URLs and sing-box reads the `.srs` binaries.
function clashMihomoRuleProviders(target, ruleProviders) {
    if (!ruleProviders || !CLASH_MIHOMO_TARGETS.has(target)) return ruleProviders
    const out = {}
    for (const [name, provider] of Object.entries(ruleProviders)) {
        const base = name.replace(/-cdn$/, '')
        // Only the personal-rules `.list` artefacts have a `.mrs` counterpart.
        // A custom preset may use the same provider name for a different file,
        // so anything that is not a personal-rules `.list` is left untouched.
        const isPersonalList = typeof provider.url === 'string' && /\.list$/i.test(provider.url)
        if (!CLASH_MRS_RULESETS.has(base) || !isPersonalList) {
            out[name] = provider
            continue
        }
        const mrs = { ...provider, behavior: 'domain', format: 'mrs' }
        if (typeof provider.path === 'string') mrs.path = provider.path.replace(/\.list$/, '.mrs')
        mrs.url = provider.url.replace(/\.list$/i, '.mrs')
        out[name] = mrs
    }
    return out
}

// Split rule-sets for the mihomo family.
//
// personal-rules publishes every mixed rule-set (domains + IP ranges + keyword
// / process rules) in three flavours next to the classical `.list`:
//
//   parts/<name>.domain.mrs     domains only            -> behaviour: domain
//   parts/<name>.ipcidr.mrs     ranges, resolved first  -> behaviour: ipcidr
//   parts/<name>.ipcidr-nr.mrs  ranges, never resolved  -> behaviour: ipcidr
//   parts/<name>.rest.list      everything else         -> behaviour: classical
//
// mihomo reads the binaries directly: the download is far smaller and the
// lookup is a trie hit instead of a linear scan over the classical rules.
//
// Every part is registered with the *same* target as the original rule-set,
// so a split never changes where a matching connection ends up: the classical
// rule matched "any entry of the set", the split matches "any entry of any
// part" and sends it to the same policy.
//
// The two ipcidr flavours are not interchangeable: mihomo resolves the
// destination before matching a provider unless the RULE-SET carries
// `no-resolve`. The classical `IP-CIDR,…,no-resolve` rules therefore become
// the `ipcidr-nr` part, whose RULE-SET keeps the `no-resolve` parameter.
function clashSplitRuleSets(target, rules, ruleProviders, clashRuleSets) {
    if (!ruleProviders || !clashRuleSets || !CLASH_MIHOMO_TARGETS.has(target)) {
        return { rules, providers: ruleProviders }
    }
    const providers = {}
    const splitRules = []
    const replaced = new Set()
    let changed = false
    for (const rule of rules) {
        const parts = String(rule).split(',')
        if (parts[0].trim().toUpperCase() !== 'RULE-SET') {
            splitRules.push(rule)
            continue
        }
        const name = (parts[1] || '').trim()
        const action = (parts[2] || '').trim()
        const provider = ruleProviders[name]
        const spec = clashRuleSets[name.replace(/-cdn$/, '')]
        // Only the personal-rules `.list` artefacts have split counterparts; a
        // custom preset may reuse the name for a different file.
        if (!provider || !spec || !Array.isArray(spec.parts) || !spec.parts.length
            || typeof provider.url !== 'string' || !/\.list$/i.test(provider.url)) {
            splitRules.push(rule)
            continue
        }
        for (const part of spec.parts) {
            const extension = part.format === 'text' ? 'list' : part.format
            const partName = `${name}-${part.name}`
            providers[partName] = {
                ...provider,
                behavior: part.behavior,
                format: part.format,
                path: `./ruleset/${partName}.${extension}`,
                url: provider.url.replace(/([^/]+)\.list$/i, (match, stem) => `parts/${stem}.${part.name}.${extension}`)
            }
            const params = Array.isArray(part.params) && part.params.length ? `,${part.params.join(',')}` : ''
            splitRules.push(`RULE-SET,${partName},${action}${params}`)
        }
        replaced.add(name)
        changed = true
    }
    if (!changed) return { rules, providers: ruleProviders }
    // The classical provider of a split rule-set is dropped: mihomo downloads
    // every registered provider, so keeping it would fetch the whole `.list`
    // next to the much smaller parts.
    for (const [name, provider] of Object.entries(ruleProviders)) {
        if (replaced.has(name) || name in providers) continue
        providers[name] = provider
    }
    return { rules: splitRules, providers }
}

function clashDnsConfig(target, rules, ruleProviders, proxyGroups) {
    if (!CLASH_MIHOMO_TARGETS.has(target)) return clashLegacyDnsConfig(target)

    const providers = ruleProviders && typeof ruleProviders === 'object' ? ruleProviders : null
    return {
        enable: true,
        ipv6: false,
        listen: '0.0.0.0:1053',
        'enhanced-mode': 'fake-ip',
        'fake-ip-range': '198.18.0.1/16',
        'fake-ip-filter-mode': 'blacklist',
        'fake-ip-filter': clashFakeIpFilter(providers),
        'cache-algorithm': 'arc',
        'default-nameserver': [...CLASH_BOOTSTRAP_DNS],
        'proxy-server-nameserver': [...CLASH_BOOTSTRAP_DNS],
        'direct-nameserver': [...CLASH_DOMESTIC_DNS],
        'direct-nameserver-follow-policy': true,
        'nameserver-policy': clashNameserverPolicy(rules, providers, proxyGroups),
        nameserver: [...CLASH_PROXY_DNS],
        'prefer-h3': false,
        'respect-rules': false,
        // mihomo defaults both to true; keeping them false would silently drop
        // the `hosts` block and the system hosts file.
        'use-hosts': true,
        'use-system-hosts': true
    }
}

// The `hosts` block pins the DoH endpoints of `direct-nameserver` to their
// authoritative addresses. Without it, a hijacked DNS answer could point
// `https://dns.alidns.com/dns-query` at a collector and break the encrypted
// path (mirrors the reference profile template).
function clashHostsConfig(target) {
    if (!CLASH_MIHOMO_TARGETS.has(target)) return null
    return { ...CLASH_BOOTSTRAP_HOSTS }
}

function clashLegacyDnsConfig(target) {
    const dns = {
        enable: true,
        ipv6: false,
        'enhanced-mode': 'fake-ip',
        'fake-ip-range': '198.18.0.1/16',
        'fake-ip-filter': [...CLASH_DNS_FAKE_IP_FILTER],
        'default-nameserver': [...CLASH_DNS_DEFAULT_NAMESERVER],
        nameserver: [...CLASH_DNS_NAMESERVER],
        fallback: [...CLASH_DNS_FALLBACK],
        'fallback-filter': { ...CLASH_DNS_FALLBACK_FILTER, ipcidr: [...CLASH_DNS_FALLBACK_FILTER.ipcidr] }
    }
    if (target !== 'clash') dns['proxy-server-nameserver'] = [...CLASH_DNS_DEFAULT_NAMESERVER]
    return dns
}

// Why a node cannot be expressed by the target client at all, or '' when it
// can. The reason is reported instead of dropping the node silently.
function unsupportedReason(node, family, targetName) {
    if (!node) return 'invalid node'
    if (node.type === 'tuic' && !familySupportsTuic(family, node)) {
        const version = node.token && !node.password ? 'v4' : 'v5'
        return `TUIC ${version} not supported by ${targetName}`
    }
    if (node.plugin && !familySupportsSsPlugin(family, node.plugin)) {
        return `SS plugin ${node.plugin} not supported by ${targetName}`
    }
    if (node.network && node.network !== 'tcp' && !familySupportsTransport(family, node.network)) {
        return `${node.network.toUpperCase()} transport not supported by ${targetName}`
    }
    return ''
}

function familyOf(target) {
    const definition = getTargetDefinition(target)
    return definition ? definition.family : 'share'
}

function targetNameOf(target) {
    const definition = getTargetDefinition(target)
    return definition ? definition.name : String(target || '')
}

function toClashProxy(node, options, target, report) {
    const extended = target !== 'clash'
    const unsupported = unsupportedReason(node, familyOf(target), targetNameOf(target))
    if (unsupported) {
        skipNode(report, unsupported)
        return null
    }
    const base = {
        name: node.name,
        server: node.server,
        port: node.port,
        udp: options.udp
    }

    switch (node.type) {
        case 'ss':
            return dropUndefined({
                ...base,
                type: 'ss',
                cipher: node.method,
                password: node.password,
                plugin: clashPluginName(node.plugin),
                'plugin-opts': normalizePluginOptions(node.pluginOpts)
            })
        case 'ssr':
            return {
                ...base,
                type: 'ssr',
                cipher: node.method,
                password: node.password,
                protocol: node.protocol,
                'protocol-param': node.protocolParam || '',
                obfs: node.obfs,
                'obfs-param': node.obfsParam || ''
            }
        case 'vmess':
            return withTransport({
                ...base,
                type: 'vmess',
                uuid: node.uuid,
                alterId: node.alterId || 0,
                cipher: node.cipher || 'auto',
                tls: node.tls || undefined,
                servername: node.tls ? node.sni : undefined,
                'skip-cert-verify': node.tls ? options.skipCert : undefined,
                network: node.network !== 'tcp' ? node.network : undefined
            }, node)
        case 'vless':
            if (!extended) return null
            return withTransport({
                ...base,
                type: 'vless',
                uuid: node.uuid,
                flow: node.flow || undefined,
                tls: node.tls || undefined,
                servername: node.sni || undefined,
                'skip-cert-verify': node.tls ? options.skipCert : undefined,
                network: node.network !== 'tcp' ? node.network : undefined,
                'reality-opts': node.reality ? {
                    'public-key': node.reality.publicKey,
                    'short-id': node.reality.shortId || undefined
                } : undefined,
                'client-fingerprint': node.reality?.fingerprint || undefined
            }, node)
        case 'trojan':
            return withTransport({
                ...base,
                type: 'trojan',
                password: node.password,
                sni: node.sni || undefined,
                alpn: node.alpn?.length ? node.alpn : undefined,
                'skip-cert-verify': options.skipCert
            }, node)
        case 'hysteria':
            if (!extended) return null
            return dropUndefined({
                ...base,
                type: 'hysteria',
                ...(target === 'stash'
                    ? {
                        'auth-str': node.auth,
                        'up-speed': node.up,
                        'down-speed': node.down
                    }
                    : {
                        auth_str: node.auth,
                        up: node.up,
                        down: node.down
                    }),
                alpn: [node.alpn || 'h3'],
                obfs: node.obfs || undefined,
                sni: node.sni || undefined,
                'skip-cert-verify': node.insecure || options.skipCert
            })
        case 'hysteria2':
            if (!extended) return null
            return dropUndefined({
                ...base,
                type: 'hysteria2',
                ...(target === 'stash' ? { auth: node.password } : { password: node.password }),
                sni: node.sni || undefined,
                obfs: node.obfs || undefined,
                'obfs-password': node.obfs ? node.obfsPassword || '' : undefined,
                'skip-cert-verify': node.insecure || options.skipCert
            })
        case 'tuic':
            if (!extended) return null
            return dropUndefined({
                ...base,
                type: 'tuic',
                version: target === 'stash' ? (node.token && !node.password ? 4 : 5) : undefined,
                uuid: node.password ? node.uuid : undefined,
                password: node.password || undefined,
                token: node.token && !node.password ? node.token : undefined,
                alpn: node.alpn || ['h3'],
                'congestion-controller': node.congestion || 'bbr',
                sni: node.sni || undefined,
                'skip-cert-verify': node.insecure || options.skipCert,
                'udp-relay-mode': node.udpRelayMode || 'native',
                'reduce-rtt': true
            })
        case 'anytls':
            if (!extended) return null
            return dropUndefined({
                ...base,
                type: 'anytls',
                password: node.password,
                sni: node.sni || undefined,
                alpn: node.alpn?.length ? node.alpn : undefined,
                'skip-cert-verify': node.insecure || options.skipCert,
                'client-fingerprint': node.fingerprint || undefined,
                'idle-session-check-interval': node.idleSessionCheckInterval || undefined,
                'idle-session-timeout': node.idleSessionTimeout || undefined,
                'min-idle-session': node.minIdleSession ?? undefined
            })
        case 'snell':
            if (!extended) return null
            return dropUndefined({
                ...base,
                type: 'snell',
                psk: node.psk,
                version: node.version || 3,
                obfs: node.obfs || undefined,
                'obfs-opts': node.obfs ? { mode: node.obfs, host: node.obfsHost || undefined } : undefined
            })
        case 'http':
            return dropUndefined({
                ...base,
                type: 'http',
                username: node.username || undefined,
                password: node.password || undefined,
                tls: node.tls || undefined,
                sni: node.sni || undefined,
                'skip-cert-verify': node.tls ? options.skipCert : undefined
            })
        case 'socks5':
            return dropUndefined({
                ...base,
                type: 'socks5',
                username: node.username || undefined,
                password: node.password || undefined,
                tls: node.tls || undefined
            })
        default:
            return null
    }
}

function withTransport(proxy, node) {
    if (node.network === 'ws' && node.ws) {
        proxy.network = 'ws'
        proxy['ws-opts'] = {
            path: node.ws.path || '/',
            headers: node.ws.headers || {}
        }
    }
    if (node.network === 'grpc' && node.grpc) {
        proxy.network = 'grpc'
        proxy['grpc-opts'] = {
            'grpc-service-name': node.grpc.serviceName || ''
        }
    }
    return dropUndefined(proxy)
}

function convertToSurge(nodes, options, target, report) {
    const proxies = nodes
        .map(node => ({ node, line: toSurgeLine(node, options, target, report) }))
        .filter(item => item.line)
    if (!proxies.length) return ''

    const lines = [
        '# Generated by LaoWang Sub Converter',
        `# Nodes: ${proxies.length}`,
        `# Target: ${target}`,
        ...reportHeaderLines(report),
        '',
        '[Proxy]'
    ]
    for (const proxy of proxies) lines.push(proxy.line)

    lines.push('', '[Proxy Group]', `PROXY = select, ${proxies.map(item => inlineName(item.node.name)).join(', ')}`)
    lines.push('', '[Rule]', 'GEOIP,CN,DIRECT', 'FINAL,PROXY')
    return lines.join('\n')
}

function toSurgeLine(node, options, target, report) {
    const unsupported = unsupportedReason(node, familyOf(target), targetNameOf(target))
    if (unsupported) {
        skipNode(report, unsupported)
        return ''
    }
    const name = inlineName(node.name)
    const server = formatHost(node.server)
    switch (node.type) {
        case 'ss':
            return appendParts(`${name} = ss, ${server}, ${node.port}, encrypt-method=${node.method}, password=${confValue(node.password)}`, [
                `udp-relay=${options.udp}`,
                shadowsocksObfs(node.plugin, node.pluginOpts, 'mode'),
                shadowsocksObfs(node.plugin, node.pluginOpts, 'host')
            ])
        case 'vmess':
            return appendParts(`${name} = vmess, ${server}, ${node.port}, username=${confValue(node.uuid)}`, [
                'vmess-aead=true',
                node.tls && 'tls=true',
                node.sni && `sni=${confValue(node.sni)}`,
                node.ws && 'ws=true',
                node.ws?.path && `ws-path=${confValue(node.ws.path)}`,
                node.ws?.headers?.Host && `ws-headers=Host:${confValue(node.ws.headers.Host)}`,
                options.skipCert && 'skip-cert-verify=true'
            ])
        case 'trojan':
            return appendParts(`${name} = trojan, ${server}, ${node.port}, password=${confValue(node.password)}`, [
                node.sni && `sni=${confValue(node.sni)}`,
                options.skipCert && 'skip-cert-verify=true'
            ])
        case 'hysteria2':
            return appendParts(`${name} = hysteria2, ${server}, ${node.port}, password=${confValue(node.password)}`, [
                node.sni && `sni=${confValue(node.sni)}`,
                node.obfsPassword && `salamander-password=${confValue(node.obfsPassword)}`,
                (node.insecure || options.skipCert) && 'skip-cert-verify=true'
            ])
        case 'snell':
            return appendParts(`${name} = snell, ${server}, ${node.port}, psk=${confValue(node.psk)}, version=${node.version || 3}`, [
                node.obfs && `obfs=${node.obfs}`,
                node.obfsHost && `obfs-host=${confValue(node.obfsHost)}`,
                `udp-relay=${options.udp}`
            ])
        case 'tuic':
            // Surge speaks TUIC v4 (token) only; a v5 node is skipped above.
            if (!node.token) {
                skipNode(report, `TUIC v5 not supported by ${targetNameOf(target)}`)
                return ''
            }
            return appendParts(`${name} = tuic, ${server}, ${node.port}, token=${confValue(node.token)}`, [
                node.alpn?.length && `alpn=${node.alpn[0]}`,
                node.sni && `sni=${confValue(node.sni)}`,
                (node.insecure || options.skipCert) && 'skip-cert-verify=true',
                options.udp && 'udp-relay=true'
            ])
        case 'anytls':
            return appendParts(`${name} = anytls, ${server}, ${node.port}, password=${confValue(node.password)}`, [
                node.sni && `sni=${confValue(node.sni)}`,
                (node.insecure || options.skipCert) && 'skip-cert-verify=true'
            ])
        case 'http':
            return appendParts(`${name} = ${node.tls ? 'https' : 'http'}, ${server}, ${node.port}${positionalAuth(node)}`, [
                node.sni && `sni=${confValue(node.sni)}`,
                (node.tls && options.skipCert) && 'skip-cert-verify=true'
            ])
        case 'socks5':
            return appendParts(`${name} = ${node.tls ? 'socks5-tls' : 'socks5'}, ${server}, ${node.port}${positionalAuth(node)}`, [
                `udp-relay=${options.udp}`,
                node.tls && node.sni && `sni=${confValue(node.sni)}`,
                (node.tls && options.skipCert) && 'skip-cert-verify=true'
            ])
        default:
            skipNode(report, `${String(node.type || 'unknown').toUpperCase()} not supported by ${targetNameOf(target)}`)
            return ''
    }
}

// ---------------------------------------------------------------------------
// Shadowrocket CONF profile
//
// Shadowrocket keeps Base64 share links by default. When `rulePreset` is set
// the target switches to a CONF profile with [General] / [Proxy] / [Proxy
// Group] / [Rule] / [URL Rewrite], using the line syntax documented by Shadowrocket's in-app
// config help and public Shadowrocket config samples. Protocols whose local
// node syntax is unknown (SSR, VLESS Reality, gRPC transports, TUIC v4 tokens)
// are skipped and counted in a header comment instead of emitting lines the
// client would reject.
// ---------------------------------------------------------------------------

const SHADOWROCKET_PRIVATE_CIDRS = [
    '127.0.0.0/8',
    '10.0.0.0/8',
    '172.16.0.0/12',
    '192.168.0.0/16',
    '100.64.0.0/10',
    '169.254.0.0/16',
    '224.0.0.0/4'
]
const SHADOWROCKET_POLICY_MAP = {
    'REJECT-DROP': 'REJECT',
    PASS: 'DIRECT',
    COMPATIBLE: 'DIRECT'
}
const SHADOWROCKET_GROUP_TYPES = new Set(['select', 'url-test', 'fallback', 'load-balance'])
const SHADOWROCKET_SIMPLE_RULES = new Set([
    'DOMAIN',
    'DOMAIN-SUFFIX',
    'DOMAIN-KEYWORD',
    'IP-CIDR',
    'IP-CIDR6',
    'GEOIP',
    'DST-PORT'
])
const SHADOWROCKET_LOGICAL_RULES = new Set(['AND', 'OR', 'NOT'])
const SHADOWROCKET_TEST_URL = 'http://www.gstatic.com/generate_204'
// Global [General] policy, aligned with the Shadowrocket field reference
// (GMOogway/shadowrocket-rules docs/01.shadowrocket_configure.md) and the
// zuluion/ShadowRocket-Template-Rule-Config template:
// - skip-proxy hands these ranges to the TUN interface; tun-excluded-routes
//   keeps private ranges out of the TUN interface (only TCP is handled there);
// - dns-server overrides the system resolver with domestic DoH first and plain
//   domestic DNS as a fallback, fallback-dns-server retries through Cloudflare
//   DoH over the proxy when none of them answer, dns-direct-fallback-proxy lets
//   direct domains that fail to resolve retry through the proxy, and
//   dns-direct-system stays off so direct lookups do not silently fall back to
//   the system resolver;
// - ipv6 / prefer-ipv6 stay off; private-ip-answer is enabled so answers that
//   legitimately point at RFC1918 addresses (router / NAS domains) are not
//   treated as DNS hijacking and forced through the proxy.
const SHADOWROCKET_GENERAL_LINES = [
    'bypass-system = true',
    'skip-proxy = localhost,127.0.0.1,192.168.0.0/16,10.0.0.0/8,172.16.0.0/12,100.64.0.0/10,*.local',
    'tun-excluded-routes = 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24, 192.0.2.0/24, 192.88.99.0/24, 192.168.0.0/16, 198.51.100.0/24, 203.0.113.0/24, 224.0.0.0/4, 255.255.255.255/32, 239.255.255.250/32',
    'dns-server = https://doh.pub/dns-query,https://dns.alidns.com/dns-query,223.5.5.5,119.29.29.29',
    'fallback-dns-server = https://1.1.1.1/dns-query#proxy',
    'ipv6 = false',
    'prefer-ipv6 = false',
    'dns-direct-system = false',
    'dns-direct-fallback-proxy = true',
    'private-ip-answer = true'
]
// Shadowrocket builtin policies. PROXY forwards through whichever node is
// selected on the app's home screen ("PROXY：代理。通过首页正在使用的代理服务器转发流量").
// [URL Rewrite] from the reference template
// (zuluion/ShadowRocket-Template-Rule-Config): bounce the retired g.cn /
// google.cn hosts to https://www.google.com with a 302 so those requests
// follow the Google routing rules instead of dead-ending on the CN domain.
const SHADOWROCKET_URL_REWRITE_LINES = [
    '^https?://(www.)?g.cn https://www.google.com 302',
    '^https?://(www.)?google.cn https://www.google.com 302'
]
const SHADOWROCKET_HOME_POLICY = 'PROXY'
const SHADOWROCKET_BUILTIN_POLICIES = ['DIRECT', 'REJECT', SHADOWROCKET_HOME_POLICY]

function convertToShadowrocket(nodes, options, report) {
    const resolved = resolveRulePreset(options.rulePreset)
    const presetId = resolved.id || DEFAULT_RULE_PRESET
    if (resolved.fallback) {
        addNote(report, `unknown rule preset "${resolved.requested}", using "${presetId}"`)
    }
    const keptNodes = filterPresetNodes(nodes, presetId)
    // Reserve the builtin policy names so a node or group called PROXY /
    // DIRECT / REJECT can never shadow a builtin (it gets a " #2" suffix).
    const usedNames = new Set(SHADOWROCKET_BUILTIN_POLICIES.map(name => name.toLocaleLowerCase()))
    const proxies = []

    for (const node of keptNodes) {
        const body = shadowrocketProxyBody(node, options)
        if (!body) {
            skipNode(report, shadowrocketSkipReason(node))
            continue
        }
        const baseName = inlineName(node.name)
        let name = baseName
        let suffix = 2
        while (usedNames.has(name.toLocaleLowerCase())) name = `${baseName} #${suffix++}`
        usedNames.add(name.toLocaleLowerCase())
        proxies.push({ name, line: `${name} = ${body}` })
    }
    if (!proxies.length) return ''

    const names = proxies.map(proxy => proxy.name)
    const { proxyGroups, rules: presetRules, ruleProviders } = applyRulePreset(names, presetId)
    const rules = shadowrocketCdnRules(presetRules, ruleProviders)

    const terminalGroup = shadowrocketTerminalGroup(rules)
    const simplifiedGroups = shadowrocketSimplifiedGroups(proxyGroups, rules, terminalGroup)
    // A select group trimmed to a single builtin candidate (PROXY / DIRECT /
    // REJECT) offers no choice at all: its rules point at that builtin
    // directly and the group is dropped, so e.g. `FINAL,🚀 Proxies` becomes
    // `FINAL,PROXY`. Only groups that still toggle (DIRECT,PROXY) or auto
    // groups referenced by a rule survive.
    const policyAlias = new Map()
    const emittedGroups = []
    for (const group of simplifiedGroups) {
        const type = SHADOWROCKET_GROUP_TYPES.has(group.type) ? group.type : 'select'
        const members = Array.isArray(group.proxies) ? group.proxies : []
        if (type === 'select' && members.length === 1 && SHADOWROCKET_BUILTIN_POLICIES.includes(members[0])) {
            policyAlias.set(group.name, members[0])
            continue
        }
        emittedGroups.push(group)
    }
    const groupNameMap = new Map()
    for (const group of emittedGroups) {
        const baseName = inlineName(group.name)
        let name = baseName
        let suffix = 2
        while (usedNames.has(name.toLocaleLowerCase())) name = `${baseName} #${suffix++}`
        usedNames.add(name.toLocaleLowerCase())
        groupNameMap.set(group.name, name)
    }
    const policyFor = value => policyAlias.get(value) || groupNameMap.get(value) || SHADOWROCKET_POLICY_MAP[value] || value

    const groupLines = emittedGroups.map(group => shadowrocketGroupLine(
        groupNameMap.get(group.name),
        group,
        policyFor
    ))
    const convertedRules = shadowrocketRules(rules, ruleProviders, policyFor)

    const header = [
        '# Generated by LaoWang Sub Converter',
        `# Nodes: ${proxies.length}`,
        '# Target: shadowrocket',
        `# Rule preset: ${presetId}`,
        ...reportHeaderLines(report),
        ...(convertedRules.dropped
            ? [`# Dropped rules: ${convertedRules.dropped}`]
            : []),
        `# Generated: ${new Date().toISOString()}`
    ]

    const sections = [
        ...header,
        '',
        '[General]',
        ...SHADOWROCKET_GENERAL_LINES,
        '',
        '[Proxy]',
        ...proxies.map(proxy => proxy.line)
    ]
    // Presets whose rules only need builtins come out with no policy group at
    // all; Shadowrocket accepts configs without a [Proxy Group] section, so
    // the empty header is left out.
    if (groupLines.length) sections.push('', '[Proxy Group]', ...groupLines)
    sections.push(
        '',
        '[Rule]',
        ...convertedRules.lines,
        '',
        '[URL Rewrite]',
        ...SHADOWROCKET_URL_REWRITE_LINES
    )
    return sections.join('\n')
}

function shadowrocketProxyBody(node, options) {
    const server = formatHost(node.server)
    const skipCert = node.insecure === true || options.skipCert === true

    switch (node.type) {
        case 'ss': {
            if (node.plugin && !['obfs', 'obfs-local'].includes(node.plugin)) return ''
            const parts = [
                'ss',
                server,
                String(node.port),
                `password=${confValue(node.password)}`,
                `method=${confValue(node.method)}`
            ]
            if (node.plugin) {
                const obfs = normalizePluginOptions(node.pluginOpts) || {}
                const mode = String(obfs.mode || '').toLowerCase()
                if (mode && !['http', 'tls'].includes(mode)) return ''
                if (mode) parts.push(`obfs=${mode}`)
                if (obfs.host) parts.push(`obfs-host=${confValue(obfs.host)}`)
            }
            return parts.join(',')
        }
        case 'ssr':
            return ''
        case 'vmess': {
            if (node.network === 'grpc') return ''
            const parts = [
                'vmess',
                server,
                String(node.port),
                `password=${confValue(node.uuid)}`,
                `alterId=${Number(node.alterId) || 0}`,
                `method=${confValue(node.cipher || 'auto')}`
            ]
            if (node.tls) parts.push('tls=true', `peer=${confValue(node.sni || node.server)}`)
            parts.push(...shadowrocketWsParts(node))
            if (skipCert) parts.push('allowInsecure=1')
            return parts.join(',')
        }
        case 'vless': {
            if (node.reality || node.network === 'grpc') return ''
            const parts = ['vless', server, String(node.port), `password=${confValue(node.uuid)}`]
            if (node.tls || node.security === 'tls') parts.push('tls=true', `peer=${confValue(node.sni || node.server)}`)
            if (node.flow) parts.push(`flow=${confValue(node.flow)}`)
            parts.push(...shadowrocketWsParts(node))
            if (skipCert) parts.push('allowInsecure=1')
            return parts.join(',')
        }
        case 'trojan': {
            if (node.network === 'grpc') return ''
            const parts = ['trojan', server, String(node.port), `password=${confValue(node.password)}`]
            if (node.sni) parts.push(`peer=${confValue(node.sni)}`)
            parts.push(...shadowrocketWsParts(node))
            if (skipCert) parts.push('allowInsecure=1')
            return parts.join(',')
        }
        case 'hysteria2': {
            const parts = ['hysteria2', server, String(node.port), `auth=${confValue(node.password)}`]
            if (node.sni) parts.push(`peer=${confValue(node.sni)}`)
            if (node.obfs && node.obfsPassword) parts.push(`obfsParam=${confValue(node.obfsPassword)}`)
            if (node.alpn?.length) parts.push(`alpn=${node.alpn.join('|')}`)
            parts.push('udp=1')
            if (skipCert) parts.push('allowInsecure=1')
            return parts.join(',')
        }
        case 'tuic': {
            if (!node.uuid || !node.password) return ''
            const parts = [
                'tuic',
                server,
                String(node.port),
                `user=${confValue(node.uuid)}`,
                `password=${confValue(node.password)}`
            ]
            if (node.sni) parts.push(`peer=${confValue(node.sni)}`)
            if (node.alpn?.length) parts.push(`alpn=${node.alpn.join('|')}`)
            parts.push('udp=1')
            if (skipCert) parts.push('allowInsecure=1')
            return parts.join(',')
        }
        case 'anytls': {
            const parts = ['anytls', server, String(node.port), `password=${confValue(node.password)}`]
            if (node.sni) parts.push(`peer=${confValue(node.sni)}`)
            if (node.alpn?.length) parts.push(`alpn=${node.alpn.join('|')}`)
            if (skipCert) parts.push('allowInsecure=1')
            return parts.join(',')
        }
        case 'snell': {
            const parts = ['snell', server, String(node.port), `password=${confValue(node.psk)}`]
            if (node.obfs) parts.push(`obfs=${confValue(node.obfs)}`)
            if (node.obfsHost) parts.push(`obfs-host=${confValue(node.obfsHost)}`)
            parts.push('udp=1')
            return parts.join(',')
        }
        case 'http':
        case 'socks5': {
            const kind = node.type === 'http'
                ? (node.tls ? 'https' : 'http')
                : (node.tls ? 'socks5-tls' : 'socks5')
            const parts = [kind, server, String(node.port)]
            if (node.username || node.password) {
                parts.push(confValue(node.username || ''), confValue(node.password || ''))
            }
            if (node.type === 'socks5' && node.tls && skipCert) parts.push('skip-common-name-verify=true')
            return parts.join(',')
        }
        default:
            return ''
    }
}

function shadowrocketWsParts(node) {
    if (node.network !== 'ws' || !node.ws) return []
    const parts = ['obfs=websocket']
    if (node.ws.path) parts.push(`obfs-uri=${confValue(node.ws.path)}`)
    const host = node.ws.headers?.Host
    if (host) parts.push(`obfs-host=${confValue(host)}`)
    return parts
}

function shadowrocketSkipReason(node) {
    if (node.type === 'ssr') return 'SSR'
    if (node.type === 'hysteria') return 'Hysteria'
    if (node.type === 'vless' && node.reality) return 'VLESS Reality'
    if (['vmess', 'vless', 'trojan'].includes(node.type) && node.network === 'grpc') return `${node.type.toUpperCase()} gRPC`
    if (node.type === 'tuic') return 'TUIC v4'
    if (node.type === 'ss') return 'SS plugin'
    return String(node.type || 'unknown').toUpperCase()
}

// The preset's MATCH / FINAL target is the final outgoing group (e.g.
// "🚀 Proxies" for the personal preset). Shadowrocket lists every policy
// group as a flat list on a phone, and a preset built for mihomo (a dozen
// select groups sharing the same four or five candidates) is unreadable
// there, so Shadowrocket output trims each select group to the one choice a
// phone user needs:
// - the terminal group becomes `select,PROXY` (builtin PROXY follows the node
//   picked on Shadowrocket's home screen);
// - other select groups follow their original default: `select,PROXY` when it
//   was a proxy/group/node, `select,DIRECT,PROXY` when DIRECT was first,
//   `select,REJECT` when REJECT was first (the extra PROXY lets the user flip
//   a direct-first group to the home node);
// - only groups that a rule points at are emitted, so unreferenced pools such
//   as the all-node Select group and the regional url-test groups disappear
//   (url-test groups referenced by a rule are kept unchanged);
// - a select group trimmed to a single builtin candidate is a shell with
//   nothing to switch, so convertToShadowrocket drops it and rewrites its
//   rules to that builtin (see policyAlias): the personal preset keeps only
//   its four DIRECT,PROXY switches, and a preset whose rules are all builtin
//   emits no [Proxy Group] section at all.
function shadowrocketTerminalGroup(rules) {
    for (const rule of rules) {
        const match = /^(?:MATCH|FINAL)\s*,\s*([^,]+)/i.exec(String(rule || '').trim())
        if (match) return match[1].trim()
    }
    return ''
}

// The policy token a Shadowrocket rule line ends up carrying; mirrors the
// parsing in shadowrocketRule so no referenced group is ever trimmed away.
function shadowrocketRulePolicy(rule) {
    const text = String(rule || '').trim()
    if (!text) return ''
    const type = text.split(',')[0].trim().toUpperCase()
    const parts = text.split(',').map(part => part.trim())
    if (type === 'MATCH' || type === 'FINAL') return parts[1] || ''
    if (type === 'RULE-SET') return parts[2] || ''
    if (SHADOWROCKET_LOGICAL_RULES.has(type)) {
        const lastComma = text.lastIndexOf(',')
        return lastComma > 0 ? text.slice(lastComma + 1).trim() : ''
    }
    if (SHADOWROCKET_SIMPLE_RULES.has(type)) return parts[2] || ''
    return ''
}

// Follow the first candidate of a group until it reaches a builtin policy; a
// node name or anything unresolvable counts as the home-screen node (PROXY).
function shadowrocketDefaultPolicy(name, groupsByName, seen = new Set()) {
    let current = String(name || '')
    while (current && !seen.has(current)) {
        seen.add(current)
        const builtin = SHADOWROCKET_POLICY_MAP[current] || current
        if (builtin === 'DIRECT' || builtin === 'REJECT' || builtin === SHADOWROCKET_HOME_POLICY) return builtin
        const group = groupsByName.get(current)
        if (!group) return SHADOWROCKET_HOME_POLICY
        current = Array.isArray(group.proxies) && group.proxies.length ? String(group.proxies[0] || '') : ''
    }
    return SHADOWROCKET_HOME_POLICY
}

function shadowrocketSimplifiedGroups(proxyGroups, rules, terminalGroup) {
    const groupsByName = new Map(proxyGroups.map(group => [group.name, group]))
    const referenced = new Set()
    for (const rule of rules) {
        const policy = shadowrocketRulePolicy(rule)
        if (policy) referenced.add(policy)
    }
    const simplified = []
    for (const group of proxyGroups) {
        const type = SHADOWROCKET_GROUP_TYPES.has(group.type) ? group.type : 'select'
        if (type !== 'select') {
            if (referenced.has(group.name)) simplified.push(group)
            continue
        }
        if (group.name === terminalGroup) {
            simplified.push({ ...group, proxies: [SHADOWROCKET_HOME_POLICY] })
            continue
        }
        if (!referenced.has(group.name)) continue
        const proxies = Array.isArray(group.proxies) ? group.proxies : []
        const fallback = shadowrocketDefaultPolicy(proxies[0], groupsByName)
        let trimmed = [SHADOWROCKET_HOME_POLICY]
        if (fallback === 'DIRECT') {
            trimmed = proxies.length > 1 ? ['DIRECT', SHADOWROCKET_HOME_POLICY] : ['DIRECT']
        } else if (fallback === 'REJECT') {
            trimmed = proxies.length > 1 ? ['REJECT', SHADOWROCKET_HOME_POLICY] : ['REJECT']
        }
        simplified.push({ ...group, proxies: trimmed })
    }
    return simplified
}

function shadowrocketGroupLine(name, group, policyFor) {
    const type = SHADOWROCKET_GROUP_TYPES.has(group.type) ? group.type : 'select'
    const parts = [type, ...(group.proxies || []).map(proxy => policyFor(proxy) || inlineName(proxy))]
    if (type !== 'select') {
        parts.push(`url=${group.url || SHADOWROCKET_TEST_URL}`, `interval=${group.interval || 300}`)
        if (type === 'url-test') parts.push(`tolerance=${group.tolerance ?? 150}`)
    }
    return `${name} = ${parts.join(',')}`
}

// Presets such as `personal` ship every rule-set twice: a
// raw.githubusercontent.com provider and a jsDelivr mirror of the same
// repo/branch/path. GitHub raw is not reachable from mainland China without a
// proxy, and Shadowrocket would sit on the dead raw line (or wait for its
// timeout) before reaching the mirror, so the Shadowrocket profile rewrites
// every RULE-SET to the jsDelivr provider and drops the now-duplicate line.
// Providers under any other URL (no mirror) are left untouched.
function shadowrocketRuleSetKey(url) {
    let parsed
    try {
        parsed = new URL(String(url || ''))
    } catch {
        return ''
    }
    const host = parsed.hostname.toLowerCase()
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (host === 'raw.githubusercontent.com' && segments.length >= 4) {
        const [owner, repo, branch, ...rest] = segments
        return `${owner}/${repo}@${branch}/${rest.join('/')}`
    }
    if (host === 'cdn.jsdelivr.net' && segments[0] === 'gh' && segments.length >= 4) {
        const [owner, repoBranch, ...rest] = segments.slice(1)
        return `${owner}/${repoBranch}/${rest.join('/')}`
    }
    return ''
}

function shadowrocketCdnRules(rules, ruleProviders) {
    if (!ruleProviders) return rules
    const providers = Object.entries(ruleProviders)
        .map(([name, provider]) => ({
            name,
            url: provider && typeof provider.url === 'string' ? provider.url : '',
            key: shadowrocketRuleSetKey(provider && provider.url),
            cdn: /^https?:\/\/cdn\.jsdelivr\.net\//i.test(String(provider && provider.url || ''))
        }))
        .filter(item => item.key)
    const cdnByKey = new Map()
    for (const provider of providers) {
        if (provider.cdn) cdnByKey.set(provider.key, provider.name)
    }
    const replacement = new Map()
    for (const provider of providers) {
        if (provider.cdn) continue
        const cdnName = cdnByKey.get(provider.key)
        if (cdnName && cdnName !== provider.name) replacement.set(provider.name, cdnName)
    }
    if (!replacement.size) return rules
    const seen = new Set()
    const rewritten = []
    for (const rule of rules) {
        const text = String(rule || '').trim()
        let next = rule
        const parts = text.split(',').map(part => part.trim())
        if ((parts[0] || '').toUpperCase() === 'RULE-SET' && replacement.has(parts[1])) {
            parts[1] = replacement.get(parts[1])
            next = parts.join(',')
        }
        if (seen.has(next)) continue
        seen.add(next)
        rewritten.push(next)
    }
    return rewritten
}

function shadowrocketRules(rules, ruleProviders, policyFor) {
    const lines = []
    let dropped = 0
    for (const rule of rules) {
        const converted = shadowrocketRule(rule, ruleProviders, policyFor)
        if (!converted) {
            dropped++
            continue
        }
        if (Array.isArray(converted)) lines.push(...converted)
        else lines.push(converted)
    }
    if (!lines.some(line => /^FINAL,/i.test(line))) lines.push('FINAL,PROXY')
    return { lines, dropped }
}

function shadowrocketRule(rule, ruleProviders, policyFor) {
    const text = String(rule || '').trim()
    if (!text) return null
    const type = text.split(',')[0].trim().toUpperCase()
    const parts = text.split(',').map(part => part.trim())

    if (type === 'MATCH') {
        return parts[1] ? `FINAL,${policyFor(parts[1])}` : null
    }
    if (type === 'FINAL') {
        if (!parts[1]) return null
        return ['FINAL', policyFor(parts[1]), ...parts.slice(2)].join(',')
    }
    if (type === 'RULE-SET') {
        const provider = parts[1] ? ruleProviders?.[parts[1]] : null
        const url = provider && typeof provider.url === 'string' ? provider.url : ''
        if (!url || !parts[2]) return null
        return `RULE-SET,${url},${policyFor(parts[2])}`
    }
    if (type === 'GEOIP' && (parts[1] || '').toUpperCase() === 'LAN') {
        if (!parts[2]) return null
        return SHADOWROCKET_PRIVATE_CIDRS.map(cidr => `IP-CIDR,${cidr},${policyFor(parts[2])},no-resolve`)
    }
    if (SHADOWROCKET_LOGICAL_RULES.has(type)) {
        const lastComma = text.lastIndexOf(',')
        if (lastComma <= 0) return null
        const policy = text.slice(lastComma + 1).trim()
        const expression = text.slice(text.indexOf(',') + 1, lastComma).trim()
        if (!policy || !expression) return null
        const logical = expression.replace(
            /\(\s*NETWORK\s*,\s*(udp|tcp)\s*\)/gi,
            (_, value) => `(PROTOCOL,${value.toUpperCase()})`
        )
        return `${type},${logical},${policyFor(policy)}`
    }
    if (SHADOWROCKET_SIMPLE_RULES.has(type)) {
        if (parts.length < 3 || !parts[2]) return null
        parts[2] = policyFor(parts[2])
        return parts.join(',')
    }
    return null
}

function convertToQuantumultX(nodes, options, report) {
    const lines = []
    for (const node of nodes) {
        const unsupported = unsupportedReason(node, 'quantumultx', targetNameOf('quantumultx'))
        if (unsupported) {
            skipNode(report, unsupported)
            continue
        }
        const line = quantumultXLine(node, options)
        if (!line) {
            skipNode(report, `${String(node.type || 'unknown').toUpperCase()} not supported by Quantumult X`)
            continue
        }
        lines.push(line)
    }
    if (!lines.length) return ''
    return [
        '# Generated by LaoWang Sub Converter',
        `# Nodes: ${lines.length}`,
        '# Target: quantumultx',
        ...reportHeaderLines(report),
        '',
        ...lines
    ].join('\n')
}

function quantumultXLine(node, options) {
    {
        const name = inlineName(node.name)
        const server = formatHost(node.server)
        switch (node.type) {
            case 'ss':
                return appendParts(`shadowsocks=${server}:${node.port}, method=${node.method}, password=${confValue(node.password)}`, [
                    shadowsocksObfs(node.plugin, node.pluginOpts, 'mode'),
                    shadowsocksObfs(node.plugin, node.pluginOpts, 'host'),
                    `udp-relay=${options.udp}`,
                    `tag=${name}`
                ])
            case 'vmess':
                return appendParts(`vmess=${server}:${node.port}, method=${node.cipher || 'auto'}, password=${confValue(node.uuid)}, tag=${name}`, [
                    node.tls && 'tls=1',
                    node.sni && `tls-host=${node.sni}`,
                    node.ws && 'obfs=ws',
                    node.ws?.path && `obfs-uri=${node.ws.path}`,
                    node.ws?.headers?.Host && `obfs-host=${node.ws.headers.Host}`,
                    options.skipCert && 'tls-verification=false'
                ])
            case 'vless':
                return appendParts(`vless=${server}:${node.port}, method=none, password=${confValue(node.uuid)}, tag=${name}`, [
                    node.ws ? (node.tls ? 'obfs=wss' : 'obfs=ws') : (node.tls && 'obfs=over-tls'),
                    node.sni && `tls-host=${node.sni}`,
                    node.flow && `vless-flow=${node.flow}`,
                    node.reality?.publicKey && `reality-base64-pubkey=${node.reality.publicKey}`,
                    node.reality?.shortId && `reality-hex-shortid=${node.reality.shortId}`,
                    node.ws?.path && `obfs-uri=${node.ws.path}`,
                    node.ws?.headers?.Host && `obfs-host=${node.ws.headers.Host}`,
                    `udp-relay=${options.udp}`,
                    options.skipCert && 'tls-verification=false'
                ])
            case 'trojan':
                return appendParts(`trojan=${server}:${node.port}, password=${confValue(node.password)}, tag=${name}`, [
                    node.sni && `tls-host=${node.sni}`,
                    options.skipCert && 'tls-verification=false'
                ])
            case 'anytls':
                return appendParts(`anytls=${server}:${node.port}, password=${confValue(node.password)}, tag=${name}`, [
                    'over-tls=true',
                    node.sni && `tls-host=${node.sni}`,
                    `udp-relay=${options.udp}`,
                    (node.insecure || options.skipCert) && 'tls-verification=false'
                ])
            case 'http':
                return appendParts(`http=${server}:${node.port}, tag=${name}`, [
                    node.username && `username=${confValue(node.username)}`,
                    node.password && `password=${confValue(node.password)}`,
                    node.tls && 'over-tls=true',
                    node.sni && `tls-host=${node.sni}`,
                    (node.tls && options.skipCert) && 'tls-verification=false'
                ])
            case 'socks5':
                return appendParts(`socks5=${server}:${node.port}, tag=${name}`, [
                    node.username && `username=${confValue(node.username)}`,
                    node.password && `password=${confValue(node.password)}`
                ])
            default:
                return ''
        }
    }
}

function convertToLoon(nodes, options, report) {
    const lines = []
    for (const node of nodes) {
        const unsupported = unsupportedReason(node, 'loon', targetNameOf('loon'))
        if (unsupported) {
            skipNode(report, unsupported)
            continue
        }
        const line = loonLine(node, options)
        if (!line) {
            skipNode(report, `${String(node.type || 'unknown').toUpperCase()} not supported by Loon`)
            continue
        }
        lines.push(line)
    }
    if (!lines.length) return ''
    return [
        '# Generated by LaoWang Sub Converter',
        `# Nodes: ${lines.length}`,
        '# Target: loon',
        ...reportHeaderLines(report),
        '',
        ...lines
    ].join('\n')
}

function loonLine(node, options) {
    {
        const name = inlineName(node.name)
        const server = formatHost(node.server)
        switch (node.type) {
            case 'ss':
                return appendParts(`${name} = Shadowsocks,${server},${node.port},${node.method},${quotedValue(node.password)}`, [
                    loonShadowsocksObfs(node.plugin, node.pluginOpts, 'mode'),
                    loonShadowsocksObfs(node.plugin, node.pluginOpts, 'host'),
                    `udp=${options.udp}`
                ])
            case 'ssr':
                return appendParts(`${name} = ShadowsocksR,${server},${node.port},${node.method},${quotedValue(node.password)}`, [
                    node.protocol && `protocol=${node.protocol}`,
                    node.protocolParam && `protocol-param=${node.protocolParam}`,
                    node.obfs && `obfs=${node.obfs}`,
                    node.obfsParam && `obfs-param=${node.obfsParam}`,
                    `udp=${options.udp}`
                ])
            case 'vmess':
                return appendParts(`${name} = vmess,${server},${node.port},auto,${quotedValue(node.uuid)}`, [
                    node.ws && 'transport=ws',
                    node.ws?.path && `path=${node.ws.path}`,
                    node.ws?.headers?.Host && `host=${node.ws.headers.Host}`,
                    node.tls && 'over-tls=true',
                    node.sni && `tls-name=${node.sni}`,
                    options.skipCert && 'skip-cert-verify=true'
                ])
            case 'vless':
                return appendParts(`${name} = VLESS,${server},${node.port},${quotedValue(node.uuid)}`, [
                    node.ws && 'transport=ws',
                    node.ws?.path && `path=${node.ws.path}`,
                    node.ws?.headers?.Host && `host=${node.ws.headers.Host}`,
                    node.tls && 'over-tls=true',
                    node.sni && `tls-name=${node.sni}`,
                    node.flow && `flow=${node.flow}`,
                    node.reality?.publicKey && `public-key=${node.reality.publicKey}`,
                    node.reality?.shortId && `short-id=${node.reality.shortId}`,
                    node.reality?.fingerprint && `client-fingerprint=${node.reality.fingerprint}`,
                    `udp=${options.udp}`,
                    options.skipCert && 'skip-cert-verify=true'
                ])
            case 'trojan':
                return appendParts(`${name} = trojan,${server},${node.port},${quotedValue(node.password)}`, [
                    node.sni && `sni=${node.sni}`,
                    options.skipCert && 'skip-cert-verify=true'
                ])
            case 'hysteria2':
                return appendParts(`${name} = Hysteria2,${server},${node.port},${quotedValue(node.password)}`, [
                    node.sni && `sni=${node.sni}`,
                    node.obfsPassword && `salamander-password=${node.obfsPassword}`,
                    `udp=${options.udp}`,
                    (node.insecure || options.skipCert) && 'skip-cert-verify=true'
                ])
            case 'anytls':
                return appendParts(`${name} = AnyTLS,${server},${node.port},${quotedValue(node.password)}`, [
                    node.sni && `sni=${node.sni}`,
                    `udp=${options.udp}`,
                    (node.insecure || options.skipCert) && 'skip-cert-verify=true'
                ])
            case 'http':
                return appendParts(`${name} = http,${server},${node.port}`, [
                    node.username && `username=${confValue(node.username)}`,
                    node.password && `password=${confValue(node.password)}`,
                    node.tls && 'over-tls=true',
                    node.sni && `sni=${node.sni}`
                ])
            case 'socks5':
                return appendParts(`${name} = socks5,${server},${node.port}`, [
                    node.username && `username=${confValue(node.username)}`,
                    node.password && `password=${confValue(node.password)}`
                ])
            default:
                return ''
        }
    }
}

function convertToBase64(nodes, report) {
    const links = []
    for (const node of nodes) {
        const link = toShareLink(node)
        if (!link) {
            skipNode(report, `invalid ${String(node.type || 'unknown').toUpperCase()} node`)
            continue
        }
        links.push(link)
    }
    if (!links.length) return ''
    return base64.encode(links.join('\n'))
}

function toShareLink(node) {
    const host = formatHost(node.server)
    switch (node.type) {
        case 'ss': {
            const plugin = serializePlugin(node.plugin, node.pluginOpts)
            const query = plugin ? `/?plugin=${encodeURIComponent(plugin)}` : ''
            return `ss://${base64.encode(`${node.method}:${node.password}`)}@${host}:${node.port}${query}#${encodeURIComponent(node.name)}`
        }
        case 'ssr': {
            const main = `${host}:${node.port}:${node.protocol}:${node.method}:${node.obfs}:${base64.encodeUrl(node.password)}`
            const params = new URLSearchParams()
            if (node.protocolParam) params.set('protoparam', base64.encodeUrl(node.protocolParam))
            if (node.obfsParam) params.set('obfsparam', base64.encodeUrl(node.obfsParam))
            params.set('remarks', base64.encodeUrl(node.name))
            return `ssr://${base64.encodeUrl(`${main}/?${params.toString()}`)}`
        }
        case 'vmess':
            return `vmess://${base64.encode(JSON.stringify({
                v: '2',
                ps: node.name,
                add: node.server,
                port: String(node.port),
                id: node.uuid,
                aid: String(node.alterId || 0),
                scy: node.cipher || 'auto',
                net: node.network || 'tcp',
                type: 'none',
                host: node.ws?.headers?.Host || '',
                path: node.ws?.path || node.grpc?.serviceName || '',
                tls: node.tls ? 'tls' : '',
                sni: node.sni || ''
            }))}`
        case 'vless': {
            const params = new URLSearchParams({ encryption: 'none', type: node.network || 'tcp' })
            if (node.security) params.set('security', node.security)
            else if (node.tls) params.set('security', 'tls')
            if (node.flow) params.set('flow', node.flow)
            if (node.sni) params.set('sni', node.sni)
            if (node.ws?.path) params.set('path', node.ws.path)
            if (node.ws?.headers?.Host) params.set('host', node.ws.headers.Host)
            if (node.grpc?.serviceName) params.set('serviceName', node.grpc.serviceName)
            if (node.reality) {
                params.set('security', 'reality')
                if (node.reality.publicKey) params.set('pbk', node.reality.publicKey)
                if (node.reality.shortId) params.set('sid', node.reality.shortId)
                params.set('fp', node.reality.fingerprint || 'chrome')
            }
            return `vless://${encodeURIComponent(node.uuid)}@${host}:${node.port}?${params.toString()}#${encodeURIComponent(node.name)}`
        }
        case 'trojan': {
            const params = new URLSearchParams()
            if (node.sni) params.set('sni', node.sni)
            if (node.alpn?.length) params.set('alpn', node.alpn.join(','))
            if (node.network === 'ws') params.set('type', 'ws')
            if (node.ws?.path) params.set('path', node.ws.path)
            if (node.ws?.headers?.Host) params.set('host', node.ws.headers.Host)
            return `trojan://${encodeURIComponent(node.password)}@${host}:${node.port}?${params.toString()}#${encodeURIComponent(node.name)}`
        }
        case 'hysteria':
            return `hysteria://${host}:${node.port}?${new URLSearchParams({
                auth: node.auth,
                upmbps: String(node.up),
                downmbps: String(node.down),
                alpn: node.alpn || 'h3',
                peer: node.sni || node.server,
                ...(node.obfs ? { obfs: node.obfs } : {}),
                ...(node.insecure ? { insecure: '1' } : {})
            }).toString()}#${encodeURIComponent(node.name)}`
        case 'hysteria2':
            return `hysteria2://${encodeURIComponent(node.password)}@${host}:${node.port}?${new URLSearchParams({
                sni: node.sni || node.server,
                ...(node.obfs ? { obfs: node.obfs, 'obfs-password': node.obfsPassword || '' } : {}),
                ...(node.insecure ? { insecure: '1' } : {})
            }).toString()}#${encodeURIComponent(node.name)}`
        case 'tuic':
            return `tuic://${node.password
                ? `${encodeURIComponent(node.uuid)}:${encodeURIComponent(node.password)}`
                : encodeURIComponent(node.token)}@${host}:${node.port}?${new URLSearchParams({
                congestion_control: node.congestion || 'bbr',
                alpn: (node.alpn || ['h3']).join(','),
                sni: node.sni || node.server,
                udp_relay_mode: node.udpRelayMode || 'native',
                ...(node.insecure ? { allow_insecure: '1' } : {})
            }).toString()}#${encodeURIComponent(node.name)}`
        case 'snell':
            return `snell://${encodeURIComponent(node.psk)}@${host}:${node.port}?${new URLSearchParams({
                version: String(node.version || 3),
                ...(node.obfs ? { obfs: node.obfs } : {}),
                ...(node.obfsHost ? { 'obfs-host': node.obfsHost } : {})
            }).toString()}#${encodeURIComponent(node.name)}`
        case 'anytls':
            return `anytls://${encodeURIComponent(node.password)}@${host}:${node.port}?${new URLSearchParams({
                sni: node.sni || node.server,
                ...(node.alpn?.length ? { alpn: node.alpn.join(',') } : {}),
                ...(node.fingerprint ? { fp: node.fingerprint } : {}),
                ...(node.insecure ? { insecure: '1' } : {}),
                ...(node.idleSessionCheckInterval ? { 'idle-session-check-interval': String(node.idleSessionCheckInterval) } : {}),
                ...(node.idleSessionTimeout ? { 'idle-session-timeout': String(node.idleSessionTimeout) } : {}),
                ...(node.minIdleSession !== undefined ? { 'min-idle-session': String(node.minIdleSession) } : {})
            }).toString()}#${encodeURIComponent(node.name)}`
        case 'http':
            return `${node.tls ? 'https' : 'http'}://${authPrefix(node)}${host}:${node.port}#${encodeURIComponent(node.name)}`
        case 'socks5':
            return `socks5://${authPrefix(node)}${host}:${node.port}#${encodeURIComponent(node.name)}`
        default:
            return ''
    }
}

function convertToSingBox(nodes, options, report) {
    const resolved = resolveRulePreset(options.rulePreset)
    const presetId = resolved.id
    if (resolved.fallback) {
        addNote(report, `unknown rule preset "${resolved.requested}", using "${presetId}"`)
    }
    const keptNodes = presetId ? filterPresetNodes(nodes, presetId) : nodes
    const nodeOutbounds = []
    for (const node of keptNodes) {
        const outbound = toSingBoxOutbound(node, options, report)
        if (!outbound) continue
        nodeOutbounds.push(outbound)
    }
    if (!nodeOutbounds.length) return ''
    const nodeTags = nodeOutbounds.map(outbound => outbound.tag)
    const proxySelector = {
        tag: 'proxy',
        type: 'selector',
        outbounds: nodeTags,
        default: nodeTags[0]
    }
    const config = {
        log: { level: 'info' },
        outbounds: [
            proxySelector,
            ...nodeOutbounds,
            { tag: 'direct', type: 'direct' }
        ],
        route: { final: 'proxy' }
    }
    if (!presetId) return JSON.stringify(config, null, 2)

    // With a rule preset the sing-box config also carries the routing rules:
    // every policy group becomes a selector / urltest outbound and every
    // rule-set becomes a remote binary rule-set (route.rule_set).
    const applied = applyRulePreset(nodeTags, presetId)
    const plan = buildSingBoxRulePlan({
        groups: applied.proxyGroups,
        rules: applied.rules,
        ruleProviders: applied.ruleProviders,
        nodeTags,
        options: { downloadDetour: 'proxy', directTag: 'direct', blockTag: 'block' }
    })
    for (const item of plan.degraded) degradeNode(report, `rule template: ${item.reason}`, item.count)
    for (const item of plan.skipped) skipNode(report, `rule template: ${item.reason}`, item.count)

    config.outbounds = [
        proxySelector,
        ...nodeOutbounds,
        ...plan.outbounds,
        { tag: 'direct', type: 'direct' },
        { tag: 'block', type: 'block' }
    ]
    config.route = {
        rules: plan.rules,
        rule_set: plan.ruleSets,
        final: plan.final || 'proxy'
    }
    return JSON.stringify(config, null, 2)
}

function toSingBoxOutbound(node, options, report) {
    const unsupported = unsupportedReason(node, 'singbox', 'sing-box')
    if (unsupported) {
        skipNode(report, unsupported)
        return null
    }
    const base = { tag: node.name, server: node.server, server_port: node.port }
    switch (node.type) {
        case 'ss':
            return dropUndefined({
                ...base,
                type: 'shadowsocks',
                method: node.method,
                password: node.password,
                plugin: singBoxPluginName(node.plugin),
                plugin_opts: serializePluginOptions(node.pluginOpts, node.plugin)
            })
        case 'vmess':
            return withSingBoxTransport({
                ...base,
                type: 'vmess',
                uuid: node.uuid,
                alter_id: node.alterId || 0,
                security: node.cipher || 'auto',
                tls: node.tls ? tlsConfig(node.sni || node.server, options.skipCert) : undefined
            }, node)
        case 'vless':
            return withSingBoxTransport({
                ...base,
                type: 'vless',
                uuid: node.uuid,
                flow: node.flow || undefined,
                tls: node.tls ? {
                    ...tlsConfig(node.sni || node.server, options.skipCert, undefined, node.reality?.fingerprint),
                    reality: node.reality ? {
                        enabled: true,
                        public_key: node.reality.publicKey,
                        short_id: node.reality.shortId || undefined
                    } : undefined
                } : undefined
            }, node)
        case 'trojan':
            return withSingBoxTransport({
                ...base,
                type: 'trojan',
                password: node.password,
                tls: tlsConfig(node.sni || node.server, options.skipCert)
            }, node)
        case 'hysteria':
            return {
                ...base,
                type: 'hysteria',
                auth_str: node.auth,
                up_mbps: node.up,
                down_mbps: node.down,
                tls: tlsConfig(node.sni || node.server, node.insecure || options.skipCert, node.alpn ? [node.alpn] : ['h3']),
                obfs: node.obfs || undefined
            }
        case 'hysteria2':
            return {
                ...base,
                type: 'hysteria2',
                password: node.password,
                tls: tlsConfig(node.sni || node.server, node.insecure || options.skipCert),
                obfs: node.obfs ? { type: node.obfs, password: node.obfsPassword || '' } : undefined
            }
        case 'tuic':
            // sing-box speaks TUIC v5 only (uuid + password).
            if (!node.uuid || !node.password) {
                skipNode(report, 'TUIC v4 not supported by sing-box')
                return null
            }
            return {
                ...base,
                type: 'tuic',
                uuid: node.uuid,
                password: node.password,
                congestion_control: node.congestion || 'bbr',
                udp_relay_mode: node.udpRelayMode || 'native',
                tls: tlsConfig(node.sni || node.server, node.insecure || options.skipCert, node.alpn || ['h3'])
            }
        case 'snell': {
            // https://sing-box.sagernet.org/configuration/outbound/snell/
            // accepts the Snell version 4 and 6 only; version 4 carries the
            // HTTP obfuscation (obfs_mode / obfs_host), version 6 replaces it
            // with traffic shaping (mode), which a share link cannot express.
            const version = Number(node.version)
            if (!version || (version !== 4 && version !== 6)) {
                skipNode(report, `Snell version ${node.version || 'unknown'} not supported by sing-box (needs 4 or 6)`)
                return null
            }
            const obfs = String(node.obfs || '').toLowerCase()
            if (obfs && !['none', 'http'].includes(obfs)) {
                skipNode(report, `Snell obfs ${node.obfs} not supported by sing-box`)
                return null
            }
            return dropUndefined({
                ...base,
                type: 'snell',
                version,
                psk: node.psk,
                ...(version === 4 && obfs ? { obfs_mode: obfs } : {}),
                ...(version === 4 && node.obfsHost ? { obfs_host: node.obfsHost } : {})
            })
        }
        case 'anytls':
            return {
                ...base,
                type: 'anytls',
                password: node.password,
                idle_session_check_interval: node.idleSessionCheckInterval || undefined,
                idle_session_timeout: node.idleSessionTimeout || undefined,
                min_idle_session: node.minIdleSession ?? undefined,
                tls: tlsConfig(node.sni || node.server, node.insecure || options.skipCert, node.alpn, node.fingerprint)
            }
        case 'http':
            return {
                ...base,
                type: 'http',
                username: node.username || undefined,
                password: node.password || undefined,
                tls: node.tls ? tlsConfig(node.sni || node.server, options.skipCert) : undefined
            }
        case 'socks5':
            return {
                ...base,
                type: 'socks',
                version: '5',
                username: node.username || undefined,
                password: node.password || undefined
            }
        default:
            return null
    }
}

function withSingBoxTransport(outbound, node) {
    if (node.network === 'ws' && node.ws) {
        outbound.transport = {
            type: 'ws',
            path: node.ws.path || '/',
            headers: node.ws.headers || {}
        }
    }
    if (node.network === 'grpc' && node.grpc) {
        outbound.transport = {
            type: 'grpc',
            service_name: node.grpc.serviceName || ''
        }
    }
    return dropUndefined(outbound)
}

function tlsConfig(serverName, insecure, alpn, fingerprint) {
    return dropUndefined({
        enabled: true,
        server_name: serverName,
        insecure,
        alpn,
        utls: fingerprint ? { enabled: true, fingerprint } : undefined
    })
}

function appendParts(base, parts) {
    const extra = parts.filter(Boolean)
    return extra.length ? `${base}, ${extra.join(', ')}` : base
}

function authPrefix(node) {
    if (!node.username && !node.password) return ''
    const user = encodeURIComponent(node.username || '')
    const password = node.password ? `:${encodeURIComponent(node.password)}` : ''
    return `${user}${password}@`
}

function prepareNodes(nodes, target, report) {
    const allowedTypes = supportedNodeTypesForTarget(target)
    const targetName = targetNameOf(target)
    const usedNames = new Set(['direct', 'reject', 'proxy'])

    return (Array.isArray(nodes) ? nodes : [])
        .filter(node => {
            if (allowedTypes.has(node.type)) return true
            skipNode(report, `${String(node.type || 'unknown').toUpperCase()} not supported by ${targetName}`)
            return false
        })
        .map((node, index) => {
            const baseName = String(node.name || `${String(node.type || 'proxy').toUpperCase()} Node ${index + 1}`)
                .replace(/[\u0000-\u001f\u007f]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim() || `Proxy Node ${index + 1}`
            let name = baseName
            let suffix = 2
            while (usedNames.has(name.toLocaleLowerCase())) {
                name = `${baseName} #${suffix++}`
            }
            usedNames.add(name.toLocaleLowerCase())
            return { ...node, name }
        })
}

function inlineName(value) {
    return String(value || 'Proxy')
        .replace(/[\r\n,=]/g, '_')
        .trim() || 'Proxy'
}

function formatHost(value) {
    const host = String(value || '').replace(/^\[|\]$/g, '')
    return host.includes(':') ? `[${host}]` : host
}

function confValue(value) {
    const text = String(value ?? '')
    return /[\s,",]/.test(text) ? quotedValue(text) : text
}

function quotedValue(value) {
    return JSON.stringify(String(value ?? ''))
}

function positionalAuth(node) {
    if (!node.username && !node.password) return ''
    return `, ${confValue(node.username || '')}, ${confValue(node.password || '')}`
}

function normalizePluginOptions(value) {
    if (!value) return undefined
    if (typeof value === 'object') return value
    const entries = String(value)
        .split(';')
        .map(part => part.split('=', 2))
        .filter(([key]) => key)
    return entries.length ? Object.fromEntries(entries) : undefined
}

function serializePluginOptions(value, plugin) {
    if (!value) return ''
    if (typeof value === 'string') return value
    return Object.entries(value)
        .filter(([, item]) => item !== false && item !== undefined && item !== null && item !== '')
        .map(([key, item]) => {
            const optionKey = ['obfs', 'obfs-local'].includes(plugin)
                ? (key === 'mode' ? 'obfs' : (key === 'host' ? 'obfs-host' : key))
                : key
            return item === true ? optionKey : `${optionKey}=${item}`
        })
        .join(';')
}

function serializePlugin(plugin, options) {
    if (!plugin) return ''
    const name = singBoxPluginName(plugin)
    const serialized = serializePluginOptions(options, plugin)
    return serialized ? `${name};${serialized}` : name
}

function clashPluginName(plugin) {
    if (!plugin) return undefined
    return plugin === 'obfs-local' ? 'obfs' : plugin
}

function singBoxPluginName(plugin) {
    if (!plugin) return undefined
    return plugin === 'obfs' ? 'obfs-local' : plugin
}

function shadowsocksObfs(plugin, options, field) {
    if (!['obfs', 'obfs-local'].includes(plugin)) return ''
    const values = normalizePluginOptions(options) || {}
    if (field === 'mode' && values.mode) return `obfs=${values.mode}`
    if (field === 'host' && values.host) return `obfs-host=${confValue(values.host)}`
    return ''
}

function loonShadowsocksObfs(plugin, options, field) {
    if (!['obfs', 'obfs-local'].includes(plugin)) return ''
    const values = normalizePluginOptions(options) || {}
    if (field === 'mode' && values.mode) return `obfs-name=${values.mode}`
    if (field === 'host' && values.host) return `obfs-host=${confValue(values.host)}`
    return ''
}

function dropUndefined(value) {
    if (Array.isArray(value)) return value.map(dropUndefined)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(
        Object.entries(value)
            .filter(([, item]) => item !== undefined && item !== null)
            .map(([key, item]) => [key, dropUndefined(item)])
    )
}
