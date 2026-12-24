import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const GROUPS = {
    select: '🚀 节点选择',
    auto: '♻️ 自动选择',
    direct: '🎯 全球直连',
    reject: '🛑 广告拦截',
    final: '🐟 漏网之鱼',
    telegram: '📲 电报消息',
    media: '🎥 流媒体',
    ai: '🤖 AI 服务',
    dev: '💻 开发工具',
    game: '🎮 游戏平台',
    netflix: '🎬 Netflix',
    disney: '🏰 Disney+',
    youtube: '📺 YouTube',
    spotify: '🎵 Spotify'
}

export const rulePresets = {
    basic: {
        name: 'Basic',
        description: 'Small, compatible rule set for general use.',
        groups: [
            { name: GROUPS.select, type: 'select', proxies: [GROUPS.auto, 'DIRECT'] },
            { name: GROUPS.auto, type: 'url-test', proxies: [], url: 'http://www.gstatic.com/generate_204', interval: 300 }
        ],
        rules: [
            `GEOIP,LAN,DIRECT`,
            `GEOIP,CN,DIRECT`,
            `MATCH,${GROUPS.select}`
        ]
    },
    standard: {
        name: 'Standard',
        description: 'Balanced rules for daily browsing, media, AI, ads and direct China traffic.',
        groups: [
            { name: GROUPS.select, type: 'select', proxies: [GROUPS.auto, GROUPS.direct] },
            { name: GROUPS.auto, type: 'url-test', proxies: [], url: 'http://www.gstatic.com/generate_204', interval: 300 },
            { name: GROUPS.telegram, type: 'select', proxies: [GROUPS.select, GROUPS.auto] },
            { name: GROUPS.media, type: 'select', proxies: [GROUPS.select, GROUPS.auto] },
            { name: GROUPS.ai, type: 'select', proxies: [GROUPS.select, GROUPS.auto] },
            { name: GROUPS.direct, type: 'select', proxies: ['DIRECT'] },
            { name: GROUPS.reject, type: 'select', proxies: ['REJECT'] },
            { name: GROUPS.final, type: 'select', proxies: [GROUPS.select, GROUPS.direct] }
        ],
        rules: [
            `DOMAIN-KEYWORD,adservice,${GROUPS.reject}`,
            `DOMAIN-KEYWORD,tracking,${GROUPS.reject}`,
            `DOMAIN-SUFFIX,openai.com,${GROUPS.ai}`,
            `DOMAIN-SUFFIX,chatgpt.com,${GROUPS.ai}`,
            `DOMAIN-SUFFIX,anthropic.com,${GROUPS.ai}`,
            `DOMAIN-SUFFIX,claude.ai,${GROUPS.ai}`,
            `DOMAIN-SUFFIX,gemini.google.com,${GROUPS.ai}`,
            `DOMAIN-SUFFIX,t.me,${GROUPS.telegram}`,
            `DOMAIN-SUFFIX,telegram.org,${GROUPS.telegram}`,
            `IP-CIDR,91.108.4.0/22,${GROUPS.telegram},no-resolve`,
            `IP-CIDR,149.154.160.0/20,${GROUPS.telegram},no-resolve`,
            `DOMAIN-SUFFIX,netflix.com,${GROUPS.media}`,
            `DOMAIN-SUFFIX,nflxvideo.net,${GROUPS.media}`,
            `DOMAIN-SUFFIX,youtube.com,${GROUPS.media}`,
            `DOMAIN-SUFFIX,googlevideo.com,${GROUPS.media}`,
            `DOMAIN-SUFFIX,spotify.com,${GROUPS.media}`,
            `DOMAIN-SUFFIX,cn,${GROUPS.direct}`,
            `DOMAIN-SUFFIX,baidu.com,${GROUPS.direct}`,
            `DOMAIN-SUFFIX,bilibili.com,${GROUPS.direct}`,
            `DOMAIN-SUFFIX,qq.com,${GROUPS.direct}`,
            `DOMAIN-SUFFIX,taobao.com,${GROUPS.direct}`,
            `GEOIP,LAN,${GROUPS.direct}`,
            `GEOIP,CN,${GROUPS.direct}`,
            `MATCH,${GROUPS.final}`
        ]
    },
    developer: {
        name: 'Developer',
        description: 'Rules for GitHub, package registries, cloud platforms and AI tools.',
        groups: [
            { name: GROUPS.select, type: 'select', proxies: [GROUPS.auto, GROUPS.direct] },
            { name: GROUPS.auto, type: 'url-test', proxies: [], url: 'http://www.gstatic.com/generate_204', interval: 300 },
            { name: GROUPS.dev, type: 'select', proxies: [GROUPS.select, GROUPS.auto] },
            { name: GROUPS.ai, type: 'select', proxies: [GROUPS.select, GROUPS.auto] },
            { name: GROUPS.direct, type: 'select', proxies: ['DIRECT'] },
            { name: GROUPS.final, type: 'select', proxies: [GROUPS.select, GROUPS.direct] }
        ],
        rules: [
            `DOMAIN-SUFFIX,github.com,${GROUPS.dev}`,
            `DOMAIN-SUFFIX,githubusercontent.com,${GROUPS.dev}`,
            `DOMAIN-SUFFIX,githubassets.com,${GROUPS.dev}`,
            `DOMAIN-SUFFIX,npmjs.org,${GROUPS.dev}`,
            `DOMAIN-SUFFIX,npmjs.com,${GROUPS.dev}`,
            `DOMAIN-SUFFIX,docker.com,${GROUPS.dev}`,
            `DOMAIN-SUFFIX,stackoverflow.com,${GROUPS.dev}`,
            `DOMAIN-SUFFIX,vercel.com,${GROUPS.dev}`,
            `DOMAIN-SUFFIX,cloudflare.com,${GROUPS.dev}`,
            `DOMAIN-SUFFIX,openai.com,${GROUPS.ai}`,
            `DOMAIN-SUFFIX,chatgpt.com,${GROUPS.ai}`,
            `DOMAIN-SUFFIX,anthropic.com,${GROUPS.ai}`,
            `DOMAIN-SUFFIX,claude.ai,${GROUPS.ai}`,
            `GEOIP,LAN,${GROUPS.direct}`,
            `GEOIP,CN,${GROUPS.direct}`,
            `MATCH,${GROUPS.final}`
        ]
    },
    gaming: {
        name: 'Gaming',
        description: 'Low-latency groups for Steam, Epic, PlayStation, Xbox, Nintendo and Discord.',
        groups: [
            { name: GROUPS.select, type: 'select', proxies: [GROUPS.auto, GROUPS.direct] },
            { name: GROUPS.auto, type: 'url-test', proxies: [], url: 'http://www.gstatic.com/generate_204', interval: 150, tolerance: 50 },
            { name: GROUPS.game, type: 'select', proxies: [GROUPS.auto, GROUPS.select] },
            { name: GROUPS.direct, type: 'select', proxies: ['DIRECT'] },
            { name: GROUPS.final, type: 'select', proxies: [GROUPS.select, GROUPS.direct] }
        ],
        rules: [
            `DOMAIN-SUFFIX,steamcommunity.com,${GROUPS.game}`,
            `DOMAIN-SUFFIX,steampowered.com,${GROUPS.game}`,
            `DOMAIN-SUFFIX,epicgames.com,${GROUPS.game}`,
            `DOMAIN-SUFFIX,playstation.com,${GROUPS.game}`,
            `DOMAIN-SUFFIX,xbox.com,${GROUPS.game}`,
            `DOMAIN-SUFFIX,nintendo.com,${GROUPS.game}`,
            `DOMAIN-SUFFIX,discord.com,${GROUPS.game}`,
            `GEOIP,LAN,${GROUPS.direct}`,
            `GEOIP,CN,${GROUPS.direct}`,
            `MATCH,${GROUPS.final}`
        ]
    },
    streaming: {
        name: 'Streaming',
        description: 'Dedicated groups for Netflix, Disney+, YouTube and Spotify.',
        groups: [
            { name: GROUPS.select, type: 'select', proxies: [GROUPS.auto, GROUPS.direct] },
            { name: GROUPS.auto, type: 'url-test', proxies: [], url: 'http://www.gstatic.com/generate_204', interval: 300 },
            { name: GROUPS.netflix, type: 'select', proxies: [GROUPS.select, GROUPS.auto] },
            { name: GROUPS.disney, type: 'select', proxies: [GROUPS.select, GROUPS.auto] },
            { name: GROUPS.youtube, type: 'select', proxies: [GROUPS.select, GROUPS.auto] },
            { name: GROUPS.spotify, type: 'select', proxies: [GROUPS.select, GROUPS.auto] },
            { name: GROUPS.direct, type: 'select', proxies: ['DIRECT'] },
            { name: GROUPS.final, type: 'select', proxies: [GROUPS.select, GROUPS.direct] }
        ],
        rules: [
            `DOMAIN-SUFFIX,netflix.com,${GROUPS.netflix}`,
            `DOMAIN-SUFFIX,nflxvideo.net,${GROUPS.netflix}`,
            `DOMAIN-SUFFIX,disneyplus.com,${GROUPS.disney}`,
            `DOMAIN-SUFFIX,dssott.com,${GROUPS.disney}`,
            `DOMAIN-SUFFIX,youtube.com,${GROUPS.youtube}`,
            `DOMAIN-SUFFIX,googlevideo.com,${GROUPS.youtube}`,
            `DOMAIN-SUFFIX,spotify.com,${GROUPS.spotify}`,
            `DOMAIN-SUFFIX,spotifycdn.com,${GROUPS.spotify}`,
            `GEOIP,LAN,${GROUPS.direct}`,
            `GEOIP,CN,${GROUPS.direct}`,
            `MATCH,${GROUPS.final}`
        ]
    }
}

// ---------------------------------------------------------------------------
// Custom rule presets
//
// A JSON preset file (optionally mounted at `${DATA_DIR}/rules.json`, or set
// via RULES_FILE) can add new presets or override built-in ones without
// rebuilding the image:
//
//   {
//     "presets": {
//       "my-preset": {
//         "name": "My preset",
//         "description": "Optional description shown in the UI.",
//         "groups": [
//           { "name": "Proxy", "type": "select", "proxies": ["Auto", "DIRECT"], "includeAll": true },
//           { "name": "Auto", "type": "url-test", "url": "http://www.gstatic.com/generate_204", "interval": 300 },
//           { "name": "HK", "type": "url-test", "filter": "(?i)🇭🇰|香港|\\b(HK|Hong ?Kong)\\b", "interval": 300 }
//         ],
//         "ruleProviders": {
//           "cn": { "type": "http", "behavior": "classical", "format": "text", "interval": 86400, "url": "https://..." }
//         },
//         "rules": ["RULE-SET,cn,DIRECT", "MATCH,Proxy"]
//       }
//     }
//   }
//
// Preset-level extension:
//   nodeFilter  - regex on node names applied before conversion: nodes that do
//                 not match are dropped from `proxies` and from every group
//                 (e.g. `^(?!.*(官网|剩余流量|到期)).*$` strips airport info
//                 pseudo-nodes). Ignored when nothing survives the filter.
//
// Group extensions handled by applyRulePreset (stripped from the YAML output):
//   includeAll  - append every node name to the group (like mihomo include-all)
//   filter      - keep only node names matching the regex; `(?i)` prefix is
//                 translated to the JS `i` flag. A filter group that matches
//                 nothing is omitted together with every reference to it, so
//                 clients never receive an empty group or a dangling name.
// url-test / fallback / load-balance groups without a filter receive every node name,
// and any group with includeAll: true (e.g. a "🚀 Select" group holding every node)
// receives every node name as well. A select group without includeAll keeps only the
// explicit proxies candidates it lists (business groups never expand node names).
//
// Rules, rule providers and group references are validated when a file loads:
// entries that reference unknown groups, policies or rule-providers are dropped
// with a console warning instead of producing a config the client cannot parse.
// ---------------------------------------------------------------------------

const PRESET_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/
const GROUP_TYPES = new Set(['select', 'url-test', 'fallback', 'load-balance', 'relay'])
const AUTO_GROUP_TYPES = new Set(['url-test', 'fallback', 'load-balance'])
const BUILTIN_POLICIES = new Set(['DIRECT', 'REJECT', 'REJECT-DROP', 'PASS', 'COMPATIBLE'])
const BUILTIN_PRESET_DIR = path.join(__dirname, '../presets')
const MAX_INLINE_RULES = 50000

const fileCache = new Map()

export function customRulesFile() {
    const dataDir = process.env.DATA_DIR || path.join(__dirname, '../../data')
    return process.env.RULES_FILE || path.join(dataDir, 'rules.json')
}

function warn(message) {
    console.warn(`[rules] ${message}`)
}

function parseRegex(pattern) {
    if (typeof pattern !== 'string') return null
    let source = pattern.trim()
    if (!source) return null
    let flags = ''
    const inline = /^\(\?([a-z]+)\)/i.exec(source)
    if (inline) {
        if (inline[1].toLowerCase().includes('i')) flags = 'i'
        source = source.slice(inline[0].length)
    }
    try {
        return new RegExp(source, flags)
    } catch {
        return null
    }
}

function sanitizeRuleProviders(raw, label) {
    if (raw === undefined || raw === null) return null
    if (typeof raw !== 'object' || Array.isArray(raw)) {
        warn(`preset "${label}": ruleProviders must be an object, ignored`)
        return null
    }
    const providers = {}
    for (const [name, value] of Object.entries(raw)) {
        if (!PRESET_ID_PATTERN.test(name)) {
            warn(`preset "${label}": skip rule-provider "${name}" (invalid name)`)
            continue
        }
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            warn(`preset "${label}": skip rule-provider "${name}" (must be an object)`)
            continue
        }
        const url = typeof value.url === 'string' ? value.url.trim() : ''
        if (!/^https?:\/\//i.test(url)) {
            warn(`preset "${label}": skip rule-provider "${name}" (url must be http or https)`)
            continue
        }
        const behavior = ['classical', 'domain', 'ipcidr'].includes(value.behavior) ? value.behavior : 'classical'
        const format = ['text', 'yaml'].includes(value.format) ? value.format : 'yaml'
        const interval = Number(value.interval)
        const rawPath = typeof value.path === 'string' ? value.path.trim() : ''
        providers[name] = {
            type: 'http',
            behavior,
            format,
            interval: Number.isFinite(interval) && interval > 0 ? Math.floor(interval) : 86400,
            path: rawPath.startsWith('./') ? rawPath : `./ruleset/${name}.${format === 'text' ? 'list' : 'yaml'}`,
            url
        }
    }
    return Object.keys(providers).length ? providers : null
}

function extractRuleSetName(rule) {
    const parts = rule.split(',')
    if (parts[0].trim().toUpperCase() !== 'RULE-SET') return null
    return (parts[1] || '').trim()
}

function extractPolicyTarget(rule) {
    const parts = rule.split(',')
    const type = parts[0].trim().toUpperCase()
    if (type === 'MATCH') return (parts[1] || '').trim()
    if (type === 'AND' || type === 'OR' || type === 'NOT') return (parts[parts.length - 1] || '').trim()
    return (parts[2] || '').trim()
}

function sanitizePreset(id, raw, source) {
    const label = `${source}:${id}`
    if (!PRESET_ID_PATTERN.test(id)) {
        warn(`skip preset "${label}": invalid id`)
        return null
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        warn(`skip preset "${label}": must be an object`)
        return null
    }
    if (!Array.isArray(raw.groups) || !raw.groups.length) {
        warn(`skip preset "${label}": groups must be a non-empty array`)
        return null
    }
    if (!Array.isArray(raw.rules) || !raw.rules.length) {
        warn(`skip preset "${label}": rules must be a non-empty array`)
        return null
    }
    if (raw.rules.length > MAX_INLINE_RULES) {
        warn(`skip preset "${label}": more than ${MAX_INLINE_RULES} inline rules, use ruleProviders instead`)
        return null
    }

    const groups = []
    const groupNames = new Set()
    for (const item of raw.groups) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            warn(`preset "${label}": skip invalid group entry`)
            continue
        }
        const name = typeof item.name === 'string' ? item.name.trim() : ''
        if (!name || groupNames.has(name)) {
            warn(`preset "${label}": skip group with missing or duplicate name "${name}"`)
            continue
        }
        const type = typeof item.type === 'string' && GROUP_TYPES.has(item.type) ? item.type : 'select'
        const proxies = Array.isArray(item.proxies)
            ? item.proxies.filter(proxy => typeof proxy === 'string' && proxy.trim()).map(proxy => proxy.trim())
            : []
        const group = { name, type, proxies }
        if (item.includeAll === true) group.includeAll = true
        if (typeof item.filter === 'string' && item.filter.trim()) {
            if (parseRegex(item.filter)) group.filter = item.filter.trim()
            else warn(`preset "${label}": group "${name}" has an invalid filter regex, ignored`)
        }
        if (typeof item.url === 'string' && /^https?:\/\//i.test(item.url.trim())) group.url = item.url.trim()
        for (const key of ['interval', 'tolerance']) {
            const number = Number(item[key])
            if (Number.isFinite(number) && number > 0) group[key] = Math.floor(number)
        }
        groups.push(group)
        groupNames.add(name)
    }
    if (!groups.length) {
        warn(`skip preset "${label}": no valid groups`)
        return null
    }

    const ruleProviders = sanitizeRuleProviders(raw.ruleProviders, label)
    const providerNames = new Set(ruleProviders ? Object.keys(ruleProviders) : [])
    const allowedPolicies = new Set([...BUILTIN_POLICIES, ...groupNames])
    const rules = []
    for (const rule of raw.rules) {
        if (typeof rule !== 'string') {
            warn(`preset "${label}": skip non-string rule`)
            continue
        }
        const text = rule.trim()
        if (!text) continue
        const providerName = extractRuleSetName(text)
        if (providerName !== null && !providerNames.has(providerName)) {
            warn(`preset "${label}": drop rule "${text}" (unknown rule-provider "${providerName}")`)
            continue
        }
        const policy = extractPolicyTarget(text)
        if (!policy || !allowedPolicies.has(policy)) {
            warn(`preset "${label}": drop rule "${text}" (unknown policy "${policy}")`)
            continue
        }
        rules.push(text)
    }
    if (!rules.length) {
        warn(`skip preset "${label}": no valid rules left`)
        return null
    }

    const preset = {
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : id,
        description: typeof raw.description === 'string' ? raw.description.trim() : '',
        groups,
        rules
    }
    if (typeof raw.nodeFilter === 'string' && raw.nodeFilter.trim()) {
        if (parseRegex(raw.nodeFilter)) preset.nodeFilter = raw.nodeFilter.trim()
        else warn(`preset "${label}": invalid nodeFilter regex, ignored`)
    }
    if (ruleProviders) preset.ruleProviders = ruleProviders
    return preset
}

function readPresetFile(filePath) {
    if (!filePath) return {}
    let stat
    try {
        stat = fs.statSync(filePath)
    } catch {
        fileCache.delete(filePath)
        return {}
    }
    if (!stat.isFile()) return {}
    const signature = `${stat.mtimeMs}:${stat.size}`
    const cached = fileCache.get(filePath)
    if (cached && cached.signature === signature) return cached.presets

    let presets = {}
    try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
        const rawPresets = parsed && typeof parsed === 'object' && parsed.presets
            && typeof parsed.presets === 'object' && !Array.isArray(parsed.presets)
            ? parsed.presets
            : null
        if (!rawPresets) {
            warn(`${filePath}: expected a JSON object with a "presets" map, file ignored`)
        } else {
            for (const [id, raw] of Object.entries(rawPresets)) {
                const preset = sanitizePreset(id, raw, filePath)
                if (preset) presets[id] = preset
            }
        }
    } catch (error) {
        warn(`${filePath}: failed to load custom rule presets (${error.message})`)
        presets = {}
    }
    fileCache.set(filePath, { signature, presets })
    return presets
}

function readBundledPresets() {
    let files = []
    try {
        files = fs.readdirSync(BUILTIN_PRESET_DIR).filter(name => name.endsWith('.json')).sort()
    } catch {
        return {}
    }
    const presets = {}
    for (const name of files) {
        Object.assign(presets, readPresetFile(path.join(BUILTIN_PRESET_DIR, name)))
    }
    return presets
}

function allPresets() {
    return {
        ...rulePresets,
        ...readBundledPresets(),
        ...readPresetFile(customRulesFile())
    }
}

export function getRulePresets() {
    return Object.entries(allPresets()).map(([id, preset]) => ({
        id,
        name: preset.name,
        description: preset.description,
        groupCount: preset.groups.length,
        ruleCount: preset.rules.length,
        hasRuleProviders: Boolean(preset.ruleProviders && Object.keys(preset.ruleProviders).length)
    }))
}

export function getRulePreset(presetId) {
    const presets = allPresets()
    return presets[presetId] || presets.basic || rulePresets.basic
}

function matchNodes(names, pattern) {
    const regex = parseRegex(pattern)
    if (!regex) return []
    return names.filter(name => regex.test(name))
}

// Preset-level node filter: nodes that do not match `nodeFilter` are dropped
// before conversion, so pseudo-nodes such as "官网：…" / "剩余流量：… GB" never
// reach `proxies` or any group. Falls back to the original list if nothing matches.
export function filterPresetNodes(nodes, presetId = 'basic') {
    const preset = getRulePreset(presetId)
    const regex = parseRegex(preset.nodeFilter || '')
    if (!regex) return nodes
    const kept = nodes.filter(node => regex.test(nodeName(node)))
    return kept.length ? kept : nodes
}

function nodeName(node) {
    return typeof node === 'string' ? node : String(node?.name || '')
}

export function applyRulePreset(nodeNames, presetId = 'basic') {
    const names = Array.isArray(nodeNames)
        ? nodeNames
            .map(item => typeof item === 'string' ? item : item?.name)
            .filter(Boolean)
        : []
    const preset = getRulePreset(presetId)
    const omitted = new Set()
    const groups = []
    for (const group of preset.groups) {
        const { includeAll, filter, ...rest } = group
        const explicit = Array.isArray(group.proxies) ? group.proxies : []
        let nodeProxies = []
        if (typeof filter === 'string' && filter.trim()) {
            nodeProxies = matchNodes(names, filter)
        } else if (AUTO_GROUP_TYPES.has(group.type)) {
            nodeProxies = names
        } else if (includeAll === true || group.name === GROUPS.select) {
            nodeProxies = names
        }
        const proxies = [...new Set([...explicit, ...nodeProxies])].filter(Boolean)
        if (!proxies.length) {
            omitted.add(group.name)
            continue
        }
        groups.push({ ...rest, proxies })
    }

    // Drop references to omitted groups (repeat until stable) and omit any
    // group that ends up empty as a result.
    let changed = true
    while (changed) {
        changed = false
        for (let i = groups.length - 1; i >= 0; i--) {
            const group = groups[i]
            const kept = group.proxies.filter(name => !omitted.has(name))
            if (kept.length !== group.proxies.length) {
                group.proxies = kept
                changed = true
            }
            if (!group.proxies.length) {
                omitted.add(group.name)
                groups.splice(i, 1)
                changed = true
            }
        }
    }

    const groupNames = new Set(groups.map(group => group.name))
    const allowed = new Set([...BUILTIN_POLICIES, ...groupNames])
    const rules = preset.rules.filter(rule => {
        const target = extractPolicyTarget(rule)
        if (!target || allowed.has(target)) return true
        warn(`preset "${presetId}": drop rule "${rule}" (group "${target}" was omitted)`)
        return false
    })

    const result = {
        proxyGroups: groups,
        rules
    }
    if (preset.ruleProviders && Object.keys(preset.ruleProviders).length) {
        result.ruleProviders = preset.ruleProviders
    }
    return result
}
