import {
    FAMILY_NODE_TYPES,
    familyProfile,
    familyRuleTemplates
} from './protocols.js'

// Node types a client can import from a share link. The share-link clients
// (v2rayN / v2rayNG / v2rayU) all read the same link formats, but each one
// only accepts a subset of the protocols.
const SHARE_LINK_NODE_TYPES = {
    v2rayn: ['ss', 'vmess', 'vless', 'trojan', 'hysteria2', 'tuic', 'http', 'socks5', 'anytls'],
    v2rayng: ['ss', 'vmess', 'vless', 'trojan', 'http', 'socks5'],
    v2rayu: ['ss', 'vmess']
}

export const TARGET_DEFINITIONS = [
    target('clashmeta', 'Clash Meta', 'Meta YAML / 推荐', 'yaml', 'mihomo'),
    target('mihomo', 'Mihomo', 'Meta 内核 YAML', 'yaml', 'mihomo'),
    target('stash', 'Stash', 'iOS / macOS YAML', 'yaml', 'mihomo'),
    target('clash', 'Clash', '经典 YAML', 'yaml', 'clash'),
    target('clashverge', 'Clash Verge', '桌面客户端', 'yaml', 'mihomo'),
    target('clashnyanpasu', 'Clash Nyanpasu', '桌面客户端', 'yaml', 'mihomo'),
    target('flclash', 'FlClash', 'Flutter 客户端', 'yaml', 'mihomo'),
    target('singbox', 'sing-box', '通用 JSON 配置', 'json', 'singbox'),
    target('hiddify', 'Hiddify', 'sing-box JSON', 'json', 'singbox'),
    target('nekobox', 'NekoBox', 'Android JSON', 'json', 'singbox'),
    target('sfa', 'SFA', 'Android sing-box', 'json', 'singbox'),
    target('sfi', 'SFI', 'iOS sing-box', 'json', 'singbox'),
    target('sfm', 'SFM', 'macOS sing-box', 'json', 'singbox'),
    target('surge', 'Surge', 'iOS / macOS CONF', 'conf', 'surge'),
    target('surfboard', 'Surfboard', 'Android CONF', 'conf', 'surfboard'),
    target('quantumultx', 'Quantumult X', 'iOS 配置片段', 'text', 'quantumultx'),
    target('loon', 'Loon', 'iOS CONF', 'conf', 'loon'),
    target('shadowrocket', 'Shadowrocket', 'Base64 链接 / CONF 模板', 'base64', 'shadowrocket'),
    target('v2rayn', 'V2RayN', 'Windows 分享链接', 'base64', 'share', SHARE_LINK_NODE_TYPES.v2rayn),
    target('v2rayng', 'V2RayNG', 'Android 分享链接', 'base64', 'share', SHARE_LINK_NODE_TYPES.v2rayng),
    target('v2rayu', 'V2rayU', 'macOS 分享链接', 'base64', 'share', SHARE_LINK_NODE_TYPES.v2rayu)
]

export const TARGET_ALIASES = {
    'clash-verge': 'clashverge',
    'clash-nyanpasu': 'clashnyanpasu',
    'sing-box': 'singbox'
}

export function normalizeTargetId(value) {
    const id = String(value || '').trim().toLowerCase()
    return TARGET_ALIASES[id] || id
}

export function getTargetDefinition(value) {
    const id = normalizeTargetId(value)
    return TARGET_DEFINITIONS.find(item => item.id === id) || null
}

// Targets that can use the shared rule-preset library. A target qualifies when
// its client family understands rule templates at all:
//   * 'full'   - mihomo / Stash / sing-box / Shadowrocket can consume remote
//                rule providers (RULE-SET);
//   * 'inline' - classic Clash only understands inline rules, so a
//                provider-based preset is degraded instead of dropped;
//   * 'none'   - the client has no rule-template support.
export function supportsRulePreset(value) {
    const definition = getTargetDefinition(value)
    if (!definition) return false
    return definition.ruleTemplates !== 'none'
}

// Effective output format for a target given the conversion options. Only
// targets whose default output is Base64 share links change format when a
// rule preset is given: Shadowrocket emits a CONF profile instead of the
// share links. The YAML / JSON targets keep their format.
export function outputInfoForTarget(value, options = {}) {
    const definition = getTargetDefinition(value)
    if (!definition) return { format: '', ...formatInfo('') }
    const rulePreset = typeof options.rulePreset === 'string' ? options.rulePreset.trim() : ''
    const format = definition.format === 'base64' && definition.rulePresets && rulePreset
        ? 'conf'
        : definition.format
    return { format, ...formatInfo(format) }
}

export function outputFormatForTarget(value, options = {}) {
    return outputInfoForTarget(value, options).format
}

function formatInfo(format) {
    if (format === 'yaml') return { extension: 'yaml', contentType: 'text/yaml; charset=utf-8' }
    if (format === 'json') return { extension: 'json', contentType: 'application/json; charset=utf-8' }
    if (format === 'conf') return { extension: 'conf', contentType: 'text/plain; charset=utf-8' }
    return { extension: 'txt', contentType: 'text/plain; charset=utf-8' }
}

function target(id, name, platform, format, family, nodeTypes) {
    const profile = familyProfile(family)
    const ruleTemplates = familyRuleTemplates(family)
    return Object.freeze({
        id,
        name,
        platform,
        format,
        ...formatInfo(format),
        family,
        familyLabel: profile ? profile.label : family,
        ruleTemplates,
        rulePresets: ruleTemplates !== 'none',
        nodeTypes: Object.freeze([...(nodeTypes || FAMILY_NODE_TYPES[family] || [])])
    })
}
