// Protocol capability profiles per output family.
//
// Every converter family renders the same node objects, but the clients behind
// them understand different subsets of the protocol surface. This module keeps
// that knowledge in one place so that:
//
//   * `shared/targets.js` can declare the node types a target supports;
//   * `server/utils/converters.js` can tell apart "the client cannot express
//     this node at all" (skip) from "the client can, but not every feature"
//     (degrade) and report both instead of dropping things silently.
//
// Evidence for the tables below
// ----------------------------
// mihomo / Clash.Meta
//   https://wiki.metacubex.one/config/proxies/ - outbound pages exist for
//   vmess, vless, trojan, hysteria, hysteria2, tuic, snell, anytls, http, ssh
//   and naive; the navigation lists shadowsocks, shadowsocksr, socks and
//   wireguard. `rule-providers` is a Clash.Meta feature (see
//   https://wiki.metacubex.one/config/rules/ and the rule-provider docs) and
//   is NOT available in classic Clash.
// sing-box
//   https://sing-box.sagernet.org/configuration/outbound/ lists direct,
//   bridge, block, socks, http, shadowsocks, vmess, trojan, naive, wireguard,
//   hysteria, shadowtls, vless, tuic, hysteria2, anytls, snell, tailcat, tor,
//   ssh, dns, selector and urltest. There is no ShadowsocksR outbound.
//   https://sing-box.sagernet.org/configuration/outbound/snell/ documents the
//   snell outbound: type/tag/server/server_port/version (4 or 6)/psk/userkey/
//   reuse/network/obfs_mode/obfs_host (v4) or mode (v6).
// Stash
//   https://stash.wiki/config/rule-providers/ - Clash.Meta style rule
//   providers are supported, so Stash shares the mihomo rule-template
//   capability (its hysteria keys differ, see `toClashProxy`).
// Shadowrocket
//   GMOogway/shadowrocket-rules docs/01.shadowrocket_configure.md - local node
//   syntax per protocol. The document has no SSR local node syntax, so SSR
//   nodes are still skipped (and reported) instead of guessing a line.
// Surge / Surfboard / Quantumult X / Loon / Clash (classic) / v2rayU
//   Their official manuals could not be fetched from this machine (the
//   Surge manual URL returns 404, the Surfboard / LoonManual /
//   Quantumult-X / v2rayU wikis are JS-rendered or minimal). The tables for
//   those families therefore reflect the node syntax this converter already
//   emits plus the protocol lists published by the clients themselves, NOT a
//   verified per-protocol official document. `docs/protocol-support.md` marks
//   them accordingly.

// Transports a family can express in a node line.
const TCP = 'tcp'
const WS = 'ws'
const GRPC = 'grpc'

// Rule-template capability of a family:
//   'full'   - the client can consume remote rule providers (RULE-SET);
//   'inline' - the client only understands inline rules (DOMAIN-*, GEOIP,
//               DST-PORT, MATCH), so a provider-based preset has to be
//               degraded;
//   'none'   - the client has no rule-template support at all.
export const RULE_TEMPLATE_MODES = ['full', 'inline', 'none']

export const PROTOCOL_FAMILIES = {
    // Mihomo / Clash.Meta family (clashmeta, mihomo, clashverge,
    // clashnyanpasu, flclash, stash) - the widest protocol surface of all
    // clients.
    mihomo: {
        id: 'mihomo',
        label: 'Mihomo / Clash.Meta',
        transports: [TCP, WS, GRPC],
        ssPlugins: ['obfs', 'obfs-local', 'v2ray-plugin'],
        tuic: 'both',
        shadowsocksr: true,
        vless: true,
        snell: true,
        anytls: true,
        hysteriaV1: true,
        hysteria2: true,
        ruleTemplates: 'full'
    },
    // Classic Clash (Dreamacro) - no VLESS / Hysteria / TUIC / AnyTLS / Snell,
    // no gRPC transport and no rule-provider support.
    clash: {
        id: 'clash',
        label: 'Clash (classic)',
        transports: [TCP, WS],
        ssPlugins: ['obfs'],
        tuic: 'none',
        shadowsocksr: true,
        vless: false,
        snell: false,
        anytls: false,
        hysteriaV1: false,
        hysteria2: false,
        ruleTemplates: 'inline'
    },
    // sing-box and every client that ships the sing-box core.
    singbox: {
        id: 'singbox',
        label: 'sing-box',
        transports: [TCP, WS, GRPC],
        ssPlugins: ['obfs', 'obfs-local', 'v2ray-plugin'],
        tuic: 'v5',
        shadowsocksr: false,
        vless: true,
        snell: true,
        anytls: true,
        hysteriaV1: true,
        hysteria2: true,
        ruleTemplates: 'full'
    },
    // Surge - TUIC v4 (token) only, no ShadowsocksR / VLESS / Hysteria v1.
    surge: {
        id: 'surge',
        label: 'Surge',
        transports: [TCP, WS],
        ssPlugins: ['obfs', 'obfs-local'],
        tuic: 'v4',
        shadowsocksr: false,
        vless: false,
        snell: true,
        anytls: true,
        hysteriaV1: false,
        hysteria2: true,
        ruleTemplates: 'none'
    },
    // Surfboard - Surge-compatible subset without TUIC.
    surfboard: {
        id: 'surfboard',
        label: 'Surfboard',
        transports: [TCP, WS],
        ssPlugins: ['obfs', 'obfs-local'],
        tuic: 'none',
        shadowsocksr: false,
        vless: false,
        snell: true,
        anytls: true,
        hysteriaV1: false,
        hysteria2: true,
        ruleTemplates: 'none'
    },
    // Quantumult X - local snippet syntax, no TUIC / ShadowsocksR / Snell.
    quantumultx: {
        id: 'quantumultx',
        label: 'Quantumult X',
        transports: [TCP, WS],
        ssPlugins: ['obfs'],
        tuic: 'none',
        shadowsocksr: false,
        vless: true,
        snell: false,
        anytls: true,
        hysteriaV1: false,
        hysteria2: false,
        ruleTemplates: 'none'
    },
    // Loon - supports VLESS + Reality and ShadowsocksR, but no TUIC / Snell.
    loon: {
        id: 'loon',
        label: 'Loon',
        transports: [TCP, WS],
        ssPlugins: ['obfs', 'obfs-local'],
        tuic: 'none',
        shadowsocksr: true,
        vless: true,
        snell: false,
        anytls: true,
        hysteriaV1: false,
        hysteria2: true,
        ruleTemplates: 'none'
    },
    // Shadowrocket - its own local node syntax. The documented `[Proxy]`
    // syntax (GMOogway/shadowrocket-rules docs/01.shadowrocket_configure.md)
    // covers ss, vmess, vless, http(s), socks5 and trojan only; VLESS Reality,
    // gRPC transports and ShadowsocksR have no local syntax. Shadowrocket can
    // still *import* an `ssr://` share link, so the family declares
    // ShadowsocksR for the share-link mode while the CONF profile skips it
    // with an explicit report.
    shadowrocket: {
        id: 'shadowrocket',
        label: 'Shadowrocket',
        transports: [TCP, WS],
        ssPlugins: ['obfs', 'obfs-local'],
        tuic: 'v5',
        shadowsocksr: true,
        vless: true,
        snell: true,
        anytls: true,
        hysteriaV1: false,
        hysteria2: true,
        ruleTemplates: 'full'
    },
    // Base64 share links (v2rayN / v2rayNG / v2rayU, Shadowrocket default).
    // A share link carries the full node spec, so a link itself never loses a
    // field - but the client importing the link still decides which protocols
    // it accepts, and each of those clients has its own list, so the node
    // types are restricted per target in `shared/targets.js`.
    share: {
        id: 'share',
        label: 'Share links',
        transports: [TCP, WS, GRPC],
        ssPlugins: ['obfs', 'obfs-local', 'v2ray-plugin'],
        tuic: 'both',
        shadowsocksr: true,
        vless: true,
        snell: true,
        anytls: true,
        hysteriaV1: true,
        hysteria2: true,
        ruleTemplates: 'none'
    }
}

const BASE_NODE_TYPES = ['ss', 'vmess', 'trojan', 'http', 'socks5']

// Node types each family can render, derived from the profile above so the
// two can never drift apart.
export const FAMILY_NODE_TYPES = Object.fromEntries(
    Object.values(PROTOCOL_FAMILIES).map(profile => {
        const types = [...BASE_NODE_TYPES]
        if (profile.shadowsocksr) types.push('ssr')
        if (profile.vless) types.push('vless')
        if (profile.hysteriaV1) types.push('hysteria')
        if (profile.hysteria2) types.push('hysteria2')
        if (profile.tuic !== 'none') types.push('tuic')
        if (profile.snell) types.push('snell')
        if (profile.anytls) types.push('anytls')
        return [profile.id, types]
    })
)

export function familyProfile(familyId) {
    return PROTOCOL_FAMILIES[familyId] || null
}

export function familyNodeTypes(familyId) {
    return FAMILY_NODE_TYPES[familyId] ? [...FAMILY_NODE_TYPES[familyId]] : []
}

// True when the family can express the given transport of a node.
export function familySupportsTransport(familyId, network) {
    const profile = familyProfile(familyId)
    if (!profile) return true
    const transport = network && network !== 'tcp' ? network : TCP
    return profile.transports.includes(transport)
}

// True when the family can express the given Shadowsocks plugin. `obfs` and
// `obfs-local` are the same plugin under two names (simple-obfs), so they are
// compared canonically.
export function canonicalSsPlugin(plugin) {
    const name = String(plugin || '').trim().toLowerCase()
    if (!name) return ''
    if (name === 'obfs' || name === 'obfs-local' || name === 'simple-obfs') return 'obfs'
    return name
}

export function familySupportsSsPlugin(familyId, plugin) {
    const profile = familyProfile(familyId)
    if (!profile || !plugin) return true
    const wanted = canonicalSsPlugin(plugin)
    return profile.ssPlugins.some(item => canonicalSsPlugin(item) === wanted)
}

// True when the family can express the TUIC version a node uses.
export function familySupportsTuic(familyId, node) {
    const profile = familyProfile(familyId)
    if (!profile) return true
    if (profile.tuic === 'none') return false
    if (profile.tuic === 'both') return true
    const isV4 = Boolean(node && node.token && !node.password)
    return profile.tuic === 'v4' ? isV4 : !isV4
}

// Rule-template capability of a family: 'full' | 'inline' | 'none'.
export function familyRuleTemplates(familyId) {
    const profile = familyProfile(familyId)
    if (!profile) return 'none'
    return RULE_TEMPLATE_MODES.includes(profile.ruleTemplates) ? profile.ruleTemplates : 'none'
}
