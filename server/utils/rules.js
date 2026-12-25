import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// The rule-preset library keeps exactly one built-in preset: `personal`
// (server/presets/personal.json, generated from Njryadmin/personal-rules).
// The five inline presets that used to live here were removed on purpose:
// they duplicated a subset of the personal rule set, and every client that
// can consume rule templates can consume the personal one.
//
// Custom templates can still be mounted through `${DATA_DIR}/rules.json`
// (or `RULES_FILE`); they are merged over the built-ins by id.
export const rulePresets = {}

// The preset used when a client asks for rule templates without naming one.
export const DEFAULT_RULE_PRESET = 'personal'

// Legacy select-group name kept for custom templates that rely on the
// "all nodes" group without declaring `includeAll`.
const LEGACY_SELECT_GROUP = '🚀 节点选择'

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
//           { "name": "Proxy", "type": "select", "proxies": ["DIRECT"], "includeAll": true },
//           { "name": "HK", "type": "url-test", "filter": "(?i)🇭🇰|香港|\\b(HK|Hong ?Kong)\\b", "url": "http://www.gstatic.com/generate_204", "interval": 300, "tolerance": 150 }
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
// `mrs` is the binary rule-set format of the mihomo family; `text` is the
// classical line format, `yaml` the classical payload list.
const RULE_PROVIDER_FORMATS = ['text', 'yaml', 'mrs']
const RULE_PROVIDER_EXTENSIONS = { text: 'list', yaml: 'yaml', mrs: 'mrs' }
const RULE_PROVIDER_BEHAVIORS = ['classical', 'domain', 'ipcidr']
const PART_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/i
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
        const behavior = RULE_PROVIDER_BEHAVIORS.includes(value.behavior) ? value.behavior : 'classical'
        const format = RULE_PROVIDER_FORMATS.includes(value.format) ? value.format : 'yaml'
        const interval = Number(value.interval)
        const rawPath = typeof value.path === 'string' ? value.path.trim() : ''
        providers[name] = {
            type: 'http',
            behavior,
            format,
            interval: Number.isFinite(interval) && interval > 0 ? Math.floor(interval) : 86400,
            path: rawPath.startsWith('./') ? rawPath : `./ruleset/${name}.${RULE_PROVIDER_EXTENSIONS[format]}`,
            url
        }
    }
    return Object.keys(providers).length ? providers : null
}

// Split rule-sets: a preset may declare that one of its rule-sets is also
// published as several smaller artefacts (personal-rules splits its mixed
// rule-sets into domain / ipcidr / ipcidr-nr / rest). The Clash converter
// then registers one provider per part and keeps the original target, so the
// routing result does not change.
//
//   "clashRuleSets": {
//     "ads": { "parts": [
//       { "name": "domain", "behavior": "domain", "format": "mrs" },
//       { "name": "ipcidr-nr", "behavior": "ipcidr", "format": "mrs", "params": ["no-resolve"] },
//       { "name": "rest", "behavior": "classical", "format": "text" }
//     ] }
//   }
//
// `params` are appended to the generated RULE-SET rule (mihomo reads
// `no-resolve` there), so the ipcidr part keeps the "never resolve the
// domain" semantics of the classical `IP-CIDR,…,no-resolve` rule.
function sanitizeClashRuleSets(raw, label) {
    if (raw === undefined || raw === null) return null
    if (typeof raw !== 'object' || Array.isArray(raw)) {
        warn(`preset "${label}": clashRuleSets must be an object, ignored`)
        return null
    }
    const out = {}
    for (const [name, value] of Object.entries(raw)) {
        if (!PRESET_ID_PATTERN.test(name)) {
            warn(`preset "${label}": skip clashRuleSets entry "${name}" (invalid name)`)
            continue
        }
        if (!value || typeof value !== 'object' || !Array.isArray(value.parts)) {
            warn(`preset "${label}": skip clashRuleSets entry "${name}" (parts must be an array)`)
            continue
        }
        const parts = []
        for (const part of value.parts) {
            if (!part || typeof part !== 'object' || Array.isArray(part)) {
                warn(`preset "${label}": skip invalid part of clashRuleSets entry "${name}"`)
                continue
            }
            const partName = typeof part.name === 'string' ? part.name.trim() : ''
            if (!PART_NAME_PATTERN.test(partName)) {
                warn(`preset "${label}": skip part with invalid name "${partName}" in "${name}"`)
                continue
            }
            if (!RULE_PROVIDER_BEHAVIORS.includes(part.behavior) || !RULE_PROVIDER_FORMATS.includes(part.format)) {
                warn(`preset "${label}": skip part "${partName}" of "${name}" (unknown behavior/format)`)
                continue
            }
            const params = Array.isArray(part.params)
                ? part.params.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim())
                : []
            const entry = { name: partName, behavior: part.behavior, format: part.format }
            if (params.length) entry.params = params
            parts.push(entry)
        }
        if (parts.length) out[name] = { parts }
    }
    return Object.keys(out).length ? out : null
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
    const clashRuleSets = sanitizeClashRuleSets(raw.clashRuleSets, label)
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
    if (clashRuleSets) preset.clashRuleSets = clashRuleSets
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
    return presets[presetId] || presets[DEFAULT_RULE_PRESET] || null
}

// Resolve the preset a request asks for. An unknown id (a bookmarked link
// that still carries a removed preset, a typo) falls back to the default
// preset, and the fallback is reported so the caller can say so instead of
// silently answering with different rules.
export function resolveRulePreset(presetId) {
    const presets = allPresets()
    const requested = typeof presetId === 'string' ? presetId.trim() : ''
    if (requested && presets[requested]) {
        return { preset: presets[requested], id: requested, requested, fallback: false }
    }
    const fallbackId = presets[DEFAULT_RULE_PRESET] ? DEFAULT_RULE_PRESET : ''
    return {
        preset: presets[fallbackId] || null,
        id: fallbackId,
        requested,
        fallback: Boolean(requested) && requested !== fallbackId
    }
}

function matchNodes(names, pattern) {
    const regex = parseRegex(pattern)
    if (!regex) return []
    return names.filter(name => regex.test(name))
}

// Preset-level node filter: nodes that do not match `nodeFilter` are dropped
// before conversion, so pseudo-nodes such as "官网：…" / "剩余流量：… GB" never
// reach `proxies` or any group. Falls back to the original list if nothing matches.
export function filterPresetNodes(nodes, presetId = DEFAULT_RULE_PRESET) {
    const preset = getRulePreset(presetId)
    const regex = parseRegex(preset?.nodeFilter || '')
    if (!regex) return nodes
    const kept = nodes.filter(node => regex.test(nodeName(node)))
    return kept.length ? kept : nodes
}

function nodeName(node) {
    return typeof node === 'string' ? node : String(node?.name || '')
}

export function applyRulePreset(nodeNames, presetId = DEFAULT_RULE_PRESET) {
    const names = Array.isArray(nodeNames)
        ? nodeNames
            .map(item => typeof item === 'string' ? item : item?.name)
            .filter(Boolean)
        : []
    const preset = getRulePreset(presetId)
    if (!preset) return { proxyGroups: [], rules: [] }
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
        } else if (includeAll === true || group.name === LEGACY_SELECT_GROUP) {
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
    if (preset.clashRuleSets && Object.keys(preset.clashRuleSets).length) {
        result.clashRuleSets = preset.clashRuleSets
    }
    return result
}
