// ---------------------------------------------------------------------------
// Clash rule preset -> sing-box route plan
//
// The rule templates shipped with this project are written in Clash syntax:
// proxy-groups + rules + rule-providers. The sing-box family of clients
// (singbox / hiddify / nekobox / sfa / sfi / sfm) uses a completely different
// route format, so this module translates a preset into the four pieces a
// sing-box config is made of:
//
//   outbounds  - one selector / urltest outbound per policy group
//   ruleSets   - remote binary rule-sets (.srs) referenced by the rules
//   rules      - route.rules, in the original preset order
//   final      - the outbound used when no rule matches (Clash `MATCH`)
//
// The function is pure: no file system, no network, no other module. It never
// throws; anything that cannot be translated is reported through `degraded`
// (translated with a fallback) or `skipped` (dropped).
//
// Rule sets are served by Njryadmin/personal-rules, which publishes a
// sing-box binary (.srs) next to every Clash text rule-set (.list):
//
//   https://cdn.jsdelivr.net/gh/Njryadmin/personal-rules@main/dist/rules/<name>.srs
//
// A preset usually references every rule-set twice (raw GitHub + jsDelivr
// mirror); both provider ids collapse into a single sing-box rule-set tag.
// ---------------------------------------------------------------------------

const DIRECT_POLICIES = new Set(['DIRECT', 'PASS', 'COMPATIBLE'])
const BLOCK_POLICIES = new Set(['REJECT', 'REJECT-DROP'])
const GROUP_TYPES = new Set(['select', 'url-test', 'fallback', 'load-balance', 'relay'])
const DEFAULT_TEST_URL = 'http://www.gstatic.com/generate_204'
const DEFAULT_TEST_INTERVAL = 300
const DEFAULT_TEST_TOLERANCE = 150

// sing-box expects the health-check interval as a duration string ("5m"),
// while a Clash group carries it as a number of seconds.
function formatDuration(seconds) {
    const total = Number(seconds)
    if (!Number.isFinite(total) || total <= 0) return `${DEFAULT_TEST_INTERVAL}s`
    const rounded = Math.round(total)
    if (rounded % 60 === 0) return `${rounded / 60}m`
    return `${rounded}s`
}

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function addIssue(bucket, reason) {
    bucket.set(reason, (bucket.get(reason) || 0) + 1)
}

function issueList(bucket) {
    return [...bucket.entries()].map(([reason, count]) => ({ reason, count }))
}

function pickTag(value, fallback) {
    return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

// Split on commas that are not nested inside parentheses.
function splitTopLevel(text) {
    const parts = []
    let depth = 0
    let buffer = ''
    for (const char of String(text)) {
        if (char === '(') depth++
        else if (char === ')') depth--
        if (char === ',' && depth === 0) {
            parts.push(buffer.trim())
            buffer = ''
            continue
        }
        buffer += char
    }
    parts.push(buffer.trim())
    return parts.filter(part => part.length > 0)
}

// Remove one balanced pair of outer parentheses, if the whole text is wrapped.
function stripOuterParens(text) {
    const value = String(text).trim()
    if (!value.startsWith('(') || !value.endsWith(')')) return value
    let depth = 0
    for (let i = 0; i < value.length; i++) {
        if (value[i] === '(') depth++
        else if (value[i] === ')') {
            depth--
            if (depth === 0) return i === value.length - 1 ? value.slice(1, -1).trim() : value
        }
    }
    return value
}

// The rule-set tag of a provider id: "ads-cdn" and "ads" are the same set.
function baseName(providerId) {
    const id = String(providerId || '').trim()
    return id.endsWith('-cdn') ? id.slice(0, -4) : id
}

// Clash port syntax: "443" (single) or "1-79" (range).
// sing-box expects lists for these fields (port: List[Integer],
// port_range: List[String]), so a single value becomes a one-item list.
function portRule(value, key) {
    const text = String(value || '').trim()
    if (/^\d+$/.test(text)) {
        const port = Number(text)
        return key === 'port' ? { port: [port] } : { source_port: [port] }
    }
    const range = /^(\d+)-(\d+)$/.exec(text)
    if (range) {
        const span = `${Number(range[1])}:${Number(range[2])}`
        return key === 'port' ? { port_range: [span] } : { source_port_range: [span] }
    }
    return null
}

// A Clash rule-provider url only maps to a sing-box rule-set when it points at
// the ".list" (or already ".srs") artifact of the same rule set.
function deriveSrsUrl(url) {
    if (typeof url !== 'string') return null
    const value = url.trim()
    if (!/^https?:\/\//i.test(value)) return null
    if (/\.list$/i.test(value)) return value.replace(/\.list$/i, '.srs')
    if (/\.srs$/i.test(value)) return value
    return null
}

// Index every provider by rule-set tag. The jsDelivr mirror ("<name>-cdn")
// wins over the raw GitHub copy, so the generated config only ever needs one
// host to reach.
function indexRuleSets(ruleProviders) {
    const index = new Map()
    for (const id of Object.keys(ruleProviders)) {
        const provider = ruleProviders[id]
        if (!isPlainObject(provider)) continue
        const url = deriveSrsUrl(provider.url)
        if (!url) continue
        const base = baseName(id)
        const existing = index.get(base)
        const preferred = id.endsWith('-cdn')
        if (!existing) {
            index.set(base, { url, providerId: id, preferred })
        } else if (preferred && !existing.preferred) {
            index.set(base, { url, providerId: id, preferred: true })
        }
    }
    return index
}

function resolveRuleSet(providerId, ctx) {
    const id = String(providerId || '').trim()
    if (!id) return { error: 'RULE-SET rule without a rule-provider name' }
    const base = baseName(id)
    const entry = ctx.ruleSetIndex.get(base)
    if (!entry) {
        return { error: `unknown rule-provider "${id}" (no sing-box rule-set available)` }
    }
    if (!ctx.ruleProviders[id] && !entry.preferred) {
        addIssue(ctx.degraded, `rule-provider "${id}" is missing, using "${entry.providerId}" for rule-set "${base}"`)
    }
    return { base, url: entry.url }
}

function resolvePolicy(name, ctx) {
    const policy = typeof name === 'string' ? name.trim() : ''
    if (!policy) return { ok: false, reason: 'rule has no policy' }
    const upper = policy.toUpperCase()
    if (DIRECT_POLICIES.has(upper)) return { ok: true, tag: ctx.directTag }
    if (BLOCK_POLICIES.has(upper)) return { ok: true, tag: ctx.blockTag }
    if (ctx.outputGroupTags.has(policy)) return { ok: true, tag: policy }
    return { ok: false, reason: `unknown policy "${policy}"` }
}

// Translate a single nested condition (no outbound, no policy).
function translateSubCondition(text, ctx) {
    const parts = splitTopLevel(text)
    const type = (parts[0] || '').toUpperCase()
    const arg = (parts[1] || '').trim()
    switch (type) {
        case 'NETWORK': {
            const network = arg.toLowerCase()
            if (network === 'tcp' || network === 'udp') return { network: [network] }
            return null
        }
        case 'DST-PORT':
            return portRule(arg, 'port')
        case 'SRC-PORT':
            return portRule(arg, 'source_port')
        case 'DOMAIN':
            return arg ? { domain: [arg] } : null
        case 'DOMAIN-SUFFIX':
            return arg ? { domain_suffix: [arg] } : null
        case 'DOMAIN-KEYWORD':
            return arg ? { domain_keyword: [arg] } : null
        case 'IP-CIDR':
            return arg ? { [arg.includes(':') ? 'ip_cidr6' : 'ip_cidr']: [arg] } : null
        case 'SRC-IP-CIDR':
            return arg ? { [arg.includes(':') ? 'source_ip_cidr6' : 'source_ip_cidr']: [arg] } : null
        case 'PROCESS-NAME':
            return arg ? { process_name: [arg] } : null
        case 'RULE-SET': {
            const ruleSet = resolveRuleSet(arg, ctx)
            if (ruleSet.error) return null
            ctx.usedRuleSets.set(ruleSet.base, ruleSet.url)
            return { rule_set: [ruleSet.base] }
        }
        case 'GEOIP': {
            const ruleSet = resolveRuleSet(arg.toLowerCase(), ctx)
            if (ruleSet.error) return null
            ctx.usedRuleSets.set(ruleSet.base, ruleSet.url)
            return { rule_set: [ruleSet.base] }
        }
        default:
            return null
    }
}

// One parenthesised group of a logical rule: either a list of conditions
// "((A),(B))" or a single condition "(A)".
function translateConditionGroup(text, ctx) {
    const raw = String(text || '').trim()
    if (!raw) return null
    let inner = raw
    if (raw.startsWith('(')) {
        inner = stripOuterParens(raw)
        if (!inner) return null
        if (inner.startsWith('(')) {
            const items = []
            for (const unit of splitTopLevel(inner)) {
                const sub = stripOuterParens(unit)
                if (!sub) continue
                const rule = translateSubCondition(sub, ctx)
                if (!rule) return null
                items.push(rule)
            }
            return items.length ? items : null
        }
    }
    const rule = translateSubCondition(inner, ctx)
    return rule ? [rule] : null
}

// Merge several conditions into one sing-box rule.
//
// sing-box removed the logical rule fields (`and` / `or` / `not`) in 1.11, so
// a Clash `AND` rule becomes a single rule that carries every condition.
// Conditions on the same field are merged into one list, which changes the
// meaning from AND to OR for that field - the caller reports it.
function mergeConditions(items) {
    const merged = {}
    const repeated = []
    for (const item of items) {
        for (const [key, value] of Object.entries(item)) {
            if (merged[key] === undefined) {
                merged[key] = value
                continue
            }
            if (!repeated.includes(key)) repeated.push(key)
            const left = Array.isArray(merged[key]) ? merged[key] : [merged[key]]
            const right = Array.isArray(value) ? value : [value]
            merged[key] = [...left, ...right]
        }
    }
    return { merged, repeated }
}

function translateLogical(type, parts, ctx) {
    const rest = parts.slice(1)
    let policy = ''
    const conditionParts = []
    if (rest.length) {
        const last = rest[rest.length - 1]
        if (last && !last.startsWith('(')) {
            policy = last.trim()
            conditionParts.push(...rest.slice(0, -1))
        } else {
            conditionParts.push(...rest)
        }
    }
    const groups = []
    for (const part of conditionParts) {
        const items = translateConditionGroup(part, ctx)
        if (!items) return { error: `${type} rule has an unsupported condition` }
        groups.push(items)
    }
    if (!groups.length) return { error: `${type} rule without conditions` }
    if (type === 'AND') {
        const flat = []
        for (const items of groups) flat.push(...items)
        const { merged, repeated } = mergeConditions(flat)
        if (repeated.length) {
            addIssue(ctx.degraded, `AND rule merged the field(s) ${repeated.join(', ')} into one list (OR semantics for that field)`)
        }
        return { rule: merged, policy }
    }
    // sing-box has no logical OR / NOT since 1.11: an OR rule would need one
    // rule per branch and a NOT rule cannot be expressed at all.
    return { error: `${type} rules are not supported by sing-box (logical rules were removed in sing-box 1.11)` }
}

// Translate one Clash rule string into a sing-box route rule (no outbound yet).
function translateRule(text, ctx) {
    const parts = splitTopLevel(text)
    const type = (parts[0] || '').toUpperCase()
    const policy = parts[2] || ''
    switch (type) {
        case 'MATCH':
            return { match: (parts[1] || '').trim() }
        case 'AND':
        case 'OR':
        case 'NOT':
            return translateLogical(type, parts, ctx)
        case 'RULE-SET': {
            const ruleSet = resolveRuleSet((parts[1] || '').trim(), ctx)
            if (ruleSet.error) return { error: ruleSet.error }
            ctx.usedRuleSets.set(ruleSet.base, ruleSet.url)
            return { rule: { rule_set: [ruleSet.base] }, policy }
        }
        case 'GEOIP': {
            const code = (parts[1] || '').trim()
            if (!code) return { error: 'GEOIP rule without a country code' }
            if (code.toUpperCase() === 'LAN') {
                return { error: 'GEOIP,LAN is not supported by sing-box (private networks need explicit route rules)' }
            }
            const ruleSet = resolveRuleSet(code.toLowerCase(), ctx)
            if (ruleSet.error) return { error: `GEOIP,${code} has no sing-box rule-set (${ruleSet.error})` }
            ctx.usedRuleSets.set(ruleSet.base, ruleSet.url)
            return { rule: { rule_set: [ruleSet.base] }, policy }
        }
        case 'DOMAIN': {
            const value = (parts[1] || '').trim()
            if (!value) return { error: 'DOMAIN rule without a domain' }
            return { rule: { domain: [value] }, policy }
        }
        case 'DOMAIN-SUFFIX': {
            const value = (parts[1] || '').trim()
            if (!value) return { error: 'DOMAIN-SUFFIX rule without a domain' }
            return { rule: { domain_suffix: [value] }, policy }
        }
        case 'DOMAIN-KEYWORD': {
            const value = (parts[1] || '').trim()
            if (!value) return { error: 'DOMAIN-KEYWORD rule without a keyword' }
            return { rule: { domain_keyword: [value] }, policy }
        }
        case 'IP-CIDR': {
            const cidr = (parts[1] || '').trim()
            if (!cidr) return { error: 'IP-CIDR rule without a CIDR' }
            return { rule: { [cidr.includes(':') ? 'ip_cidr6' : 'ip_cidr']: [cidr] }, policy }
        }
        case 'SRC-IP-CIDR': {
            const cidr = (parts[1] || '').trim()
            if (!cidr) return { error: 'SRC-IP-CIDR rule without a CIDR' }
            return { rule: { [cidr.includes(':') ? 'source_ip_cidr6' : 'source_ip_cidr']: [cidr] }, policy }
        }
        case 'DST-PORT': {
            const port = portRule((parts[1] || '').trim(), 'port')
            if (!port) return { error: 'DST-PORT rule with an invalid port' }
            return { rule: port, policy }
        }
        case 'SRC-PORT': {
            const port = portRule((parts[1] || '').trim(), 'source_port')
            if (!port) return { error: 'SRC-PORT rule with an invalid port' }
            return { rule: port, policy }
        }
        case 'PROCESS-NAME': {
            const name = (parts[1] || '').trim()
            if (!name) return { error: 'PROCESS-NAME rule without a process name' }
            return { rule: { process_name: [name] }, policy }
        }
        default:
            return { error: `unknown rule type "${parts[0] || ''}"` }
    }
}

// Groups that reference each other in a cycle cannot be expressed as
// sing-box outbounds. Detect every group on a cycle with an iterative walk so
// that a malicious or broken preset can never loop forever.
function findCyclicGroups(graph) {
    const WHITE = 0
    const GREY = 1
    const BLACK = 2
    const color = new Map()
    const cyclic = new Set()
    for (const start of graph.keys()) {
        if (color.get(start)) continue
        color.set(start, GREY)
        const path = [start]
        const stack = [{ name: start, index: 0 }]
        while (stack.length) {
            const frame = stack[stack.length - 1]
            const refs = graph.get(frame.name) || []
            if (frame.index < refs.length) {
                const next = refs[frame.index++]
                const state = color.get(next) || WHITE
                if (state === GREY) {
                    const startIndex = path.indexOf(next)
                    if (startIndex >= 0) {
                        for (const name of path.slice(startIndex)) cyclic.add(name)
                    }
                } else if (state === WHITE) {
                    color.set(next, GREY)
                    path.push(next)
                    stack.push({ name: next, index: 0 })
                }
            } else {
                color.set(frame.name, BLACK)
                stack.pop()
                path.pop()
            }
        }
    }
    return cyclic
}

/**
 * Translate a Clash-style rule preset into a sing-box route plan.
 *
 * @param {Object} input
 * @param {Array<{name:string,type:string,proxies:string[],url?:string,interval?:number,tolerance?:number}>} input.groups
 *        已展开好的 group 列表（proxies 里已经是具体的成员名/节点名）
 * @param {string[]} input.rules  Clash 规则字符串数组
 * @param {Object<string,Object>} input.ruleProviders  providerId -> provider
 * @param {string[]} input.nodeTags  节点 outbound 的 tag 列表（= 节点名）
 * @param {Object} [input.options]
 * @param {string} [input.options.downloadDetour='proxy']  rule_set 下载用的 detour outbound tag
 * @param {string} [input.options.directTag='direct']
 * @param {string} [input.options.blockTag='block']
 * @returns {{outbounds:Object[], ruleSets:Object[], rules:Object[], final:string, degraded:Array<{reason:string,count:number}>, skipped:Array<{reason:string,count:number}>}}
 */
export function buildSingBoxRulePlan(input) {
    const source = isPlainObject(input) ? input : {}
    const options = isPlainObject(source.options) ? source.options : {}
    const directTag = pickTag(options.directTag, 'direct')
    const blockTag = pickTag(options.blockTag, 'block')
    const downloadDetour = pickTag(options.downloadDetour, 'proxy')
    const nodeTags = new Set(
        (Array.isArray(source.nodeTags) ? source.nodeTags : [])
            .filter(tag => typeof tag === 'string' && tag.trim())
            .map(tag => tag.trim())
    )
    const ruleProviders = isPlainObject(source.ruleProviders) ? source.ruleProviders : {}

    const degraded = new Map()
    const skipped = new Map()
    const ctx = {
        directTag,
        blockTag,
        ruleProviders,
        ruleSetIndex: indexRuleSets(ruleProviders),
        usedRuleSets: new Map(),
        outputGroupTags: new Set(),
        degraded
    }

    // -- groups -------------------------------------------------------------
    const groups = []
    const groupByName = new Map()
    for (const raw of Array.isArray(source.groups) ? source.groups : []) {
        if (!isPlainObject(raw)) {
            addIssue(degraded, 'skip invalid group entry')
            continue
        }
        const name = typeof raw.name === 'string' ? raw.name.trim() : ''
        if (!name) {
            addIssue(degraded, 'skip group without a name')
            continue
        }
        if (groupByName.has(name)) {
            addIssue(degraded, `duplicate group "${name}" ignored`)
            continue
        }
        const type = typeof raw.type === 'string' && GROUP_TYPES.has(raw.type.trim())
            ? raw.type.trim()
            : 'select'
        const group = {
            name,
            type,
            proxies: (Array.isArray(raw.proxies) ? raw.proxies : [])
                .filter(member => typeof member === 'string' && member.trim())
                .map(member => member.trim()),
            url: typeof raw.url === 'string' && /^https?:\/\//i.test(raw.url.trim()) ? raw.url.trim() : '',
            interval: Number.isFinite(Number(raw.interval)) && Number(raw.interval) > 0 ? Math.floor(Number(raw.interval)) : 0,
            tolerance: Number.isFinite(Number(raw.tolerance)) && Number(raw.tolerance) > 0 ? Math.floor(Number(raw.tolerance)) : 0,
            refs: []
        }
        groups.push(group)
        groupByName.set(name, group)
    }

    // Split every member into node / builtin policy / group reference.
    for (const group of groups) {
        const seenRefs = new Set()
        for (const member of group.proxies) {
            if (nodeTags.has(member)) continue
            if (DIRECT_POLICIES.has(member.toUpperCase()) || BLOCK_POLICIES.has(member.toUpperCase())) continue
            if (groupByName.has(member)) {
                if (seenRefs.has(member)) {
                    addIssue(degraded, `group "${group.name}" references group "${member}" more than once, kept once`)
                    continue
                }
                seenRefs.add(member)
                group.refs.push(member)
                continue
            }
            addIssue(degraded, `group "${group.name}" dropped unknown member "${member}"`)
        }
    }

    // Break cycles before anything else: a group on a cycle keeps its node
    // members only, every group reference is dropped.
    const cyclic = findCyclicGroups(new Map(groups.map(group => [group.name, group.refs])))
    for (const group of groups) {
        if (!cyclic.has(group.name)) continue
        if (group.refs.length) {
            addIssue(degraded, `group "${group.name}" has a cyclic group reference, degraded to its node/direct members only`)
        }
        group.refs = []
    }

    // Drop groups that end up empty, and references to them, until stable.
    const omitted = new Set()
    let changed = true
    while (changed) {
        changed = false
        for (const group of groups) {
            if (omitted.has(group.name)) continue
            const hasMembers = group.proxies.some(member => {
                if (nodeTags.has(member)) return true
                const upper = member.toUpperCase()
                if (DIRECT_POLICIES.has(upper) || BLOCK_POLICIES.has(upper)) return true
                return group.refs.includes(member) && !omitted.has(member)
            })
            if (!hasMembers) {
                omitted.add(group.name)
                changed = true
            }
        }
    }

    // Final membership of every surviving group, in the preset order.
    const outbounds = []
    for (const group of groups) {
        if (omitted.has(group.name)) continue
        const members = []
        for (const member of group.proxies) {
            if (nodeTags.has(member)) {
                if (!members.includes(member)) members.push(member)
                continue
            }
            const upper = member.toUpperCase()
            if (DIRECT_POLICIES.has(upper)) {
                if (!members.includes(directTag)) members.push(directTag)
                continue
            }
            if (BLOCK_POLICIES.has(upper)) {
                if (!members.includes(blockTag)) members.push(blockTag)
                continue
            }
            if (group.refs.includes(member)) {
                if (omitted.has(member)) {
                    addIssue(degraded, `group "${group.name}" dropped reference to omitted group "${member}"`)
                    continue
                }
                if (!members.includes(member)) members.push(member)
                continue
            }
        }
        if (!members.length) {
            omitted.add(group.name)
            addIssue(degraded, `group "${group.name}" omitted (no members)`)
            continue
        }
        if (group.type === 'select') {
            outbounds.push({
                type: 'selector',
                tag: group.name,
                outbounds: members,
                default: members[0]
            })
        } else {
            if (group.type !== 'url-test') {
                addIssue(degraded, `group "${group.name}" type "${group.type}" degraded to urltest`)
            }
            outbounds.push({
                type: 'urltest',
                tag: group.name,
                outbounds: members,
                url: group.url || DEFAULT_TEST_URL,
                interval: formatDuration(group.interval || DEFAULT_TEST_INTERVAL),
                tolerance: group.tolerance || DEFAULT_TEST_TOLERANCE
            })
        }
        ctx.outputGroupTags.add(group.name)
    }

    // -- rules --------------------------------------------------------------
    const rules = []
    let final = ''
    for (const raw of Array.isArray(source.rules) ? source.rules : []) {
        if (typeof raw !== 'string' || !raw.trim()) {
            addIssue(skipped, 'skip empty or non-string rule')
            continue
        }
        const result = translateRule(raw.trim(), ctx)
        if (result.error) {
            addIssue(skipped, result.error)
            continue
        }
        if (result.match !== undefined) {
            const policy = resolvePolicy(result.match, ctx)
            if (!policy.ok) {
                addIssue(skipped, `MATCH rule: ${policy.reason}`)
                continue
            }
            final = policy.tag
            continue
        }
        const policy = resolvePolicy(result.policy, ctx)
        if (!policy.ok) {
            addIssue(skipped, `rule "${raw.trim()}": ${policy.reason}`)
            continue
        }
        rules.push({ ...result.rule, outbound: policy.tag })
    }

    if (!final && outbounds.length) final = outbounds[0].tag

    // A preset references every rule-set twice (raw GitHub + jsDelivr mirror),
    // which produces the very same sing-box rule twice. Keep the first one.
    const seenRules = new Set()
    const uniqueRules = []
    let duplicates = 0
    for (const rule of rules) {
        const key = JSON.stringify(rule)
        if (seenRules.has(key)) {
            duplicates++
            continue
        }
        seenRules.add(key)
        uniqueRules.push(rule)
    }
    if (duplicates) {
        addIssue(degraded, `${duplicates} duplicate rules removed (the raw and the jsDelivr copy of the same rule-set)`)
    }

    // -- rule sets ----------------------------------------------------------
    const ruleSets = []
    for (const [tag, url] of ctx.usedRuleSets) {
        ruleSets.push({
            tag,
            type: 'remote',
            format: 'binary',
            url,
            download_detour: downloadDetour
        })
    }

    return {
        outbounds,
        ruleSets,
        rules: uniqueRules,
        final,
        degraded: issueList(degraded),
        skipped: issueList(skipped)
    }
}
