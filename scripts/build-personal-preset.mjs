#!/usr/bin/env node
// Regenerate server/presets/personal.json from a personal-rules checkout.
//
// Usage:
//   node scripts/build-personal-preset.mjs <path-to-personal-rules>
//
// It reads config/policy.json (groups, rule order, provider -> policy mapping)
// and expects the rulesets to live under dist/rules/<name>.list in the same
// repository. Re-run it whenever personal-rules changes its policy or rules.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outputFile = path.join(__dirname, '../server/presets/personal.json')
const REPO = 'Njryadmin/personal-rules'
const BRANCH = 'main'
const HEALTH_URL = 'http://www.gstatic.com/generate_204'
const HEALTH_INTERVAL = 300
const HEALTH_TOLERANCE = 150

// Node-level exclusion, kept in sync with proxy-providers.Subscribe.filter in
// personal-rules scripts/sync.ps1: airport info pseudo-nodes such as
// "🌐 官网：…" / "🌐 剩余流量：… GB" / "🌐 套餐到期：…" are dropped before conversion.
const NODE_FILTER = '^(?!.*(DIRECT|直接连接|群|邀请|返利|循环|官网|客服|网站|网址|获取|订阅|流量|到期|机场|下次|版本|官址|备用|过期|已用|联系|邮箱|工单|贩卖|通知|倒卖|防止|地址|频道|无法|说明|提示|特别|访问|支持|教程|关注|更新|作者|加入|剩余|重置|套餐|USE|USED|TOTAL|EXPIRE|EMAIL|Panel|Channel|Author|Traffic|GB|Expire)).*$'

const sourceRoot = process.argv[2]
if (!sourceRoot) {
    console.error('Usage: node scripts/build-personal-preset.mjs <path-to-personal-rules>')
    process.exit(1)
}

// Emoji prefix for every policy group; regional groups use their flag.
const GROUP_EMOJI = {
    Proxies: '🚀',
    Select: '🚀',
    Proxy: '🛰️',
    AI: '🤖',
    Telegram: '📲',
    Streaming: '🎥',
    Social: '💬',
    Game: '🎮',
    Payment: '💳',
    Google: '🔍',
    Microsoft: '🪟',
    Apple: '🍎',
    HongKong: '🇭🇰',
    Taiwan: '🇹🇼',
    Japan: '🇯🇵',
    Singapore: '🇸🇬',
    'United States': '🇺🇸',
    Korea: '🇰🇷',
    Other: '🌐',
    HomeBroadband: '🏠',
    LowRate: '💰',
    NonstandardPort: '🔌'
}

const displayName = name => (GROUP_EMOJI[name] ? `${GROUP_EMOJI[name]} ${name}` : name)

// Rewrite the trailing policy token of a raw rule (e.g. `MATCH,Final`) to its emoji name.
const renameRawRule = rule => rule.replace(/,([^,]+)$/, (match, policy) => `,${displayName(policy.trim())}`)

const policyFile = path.join(sourceRoot, 'config', 'policy.json')
const policy = JSON.parse(fs.readFileSync(policyFile, 'utf8'))

const groups = Object.entries(policy.groups || {}).map(([name, group]) => {
    const type = group.type || 'select'
    const item = { name: displayName(name), type }
    if (group.includeAll) item.includeAll = true
    if (group.filter) item.filter = group.filter
    const proxies = Array.isArray(group.proxies) ? group.proxies.map(displayName) : []
    if (proxies.length) item.proxies = proxies
    if (type !== 'select') {
        item.url = HEALTH_URL
        item.interval = HEALTH_INTERVAL
        item.tolerance = HEALTH_TOLERANCE
    }
    return item
})

const providerUrl = (name, cdn) => cdn
    ? `https://cdn.jsdelivr.net/gh/${REPO}@${BRANCH}/dist/rules/${name}.list`
    : `https://raw.githubusercontent.com/${REPO}/${BRANCH}/dist/rules/${name}.list`

// mihomo-only split artefacts. personal-rules publishes every mixed rule-set
// (domains + IP ranges + keyword / process rules) in smaller parts next to the
// classical `.list`; the mihomo family loads those binaries instead of the
// text. The split parts carry the same routing target, so the routing result
// does not change - only the download size and the lookup cost.
//
// `ipcidr-nr` keeps the `no-resolve` parameter: mihomo resolves the
// destination before matching a rule-provider unless the RULE-SET says
// `no-resolve`, which is what the classical `IP-CIDR,…,no-resolve` rules mean.
//
// Splitting is only worth it for sets that are large enough; for small ones
// the extra providers cost more than the saved bytes.
const SPLIT_MIN_BYTES = 64 * 1024
const SPLIT_PARTS = [
    { name: 'domain', file: '.domain.mrs', behavior: 'domain', format: 'mrs' },
    { name: 'ipcidr', file: '.ipcidr.mrs', behavior: 'ipcidr', format: 'mrs' },
    { name: 'ipcidr-nr', file: '.ipcidr-nr.mrs', behavior: 'ipcidr', format: 'mrs', params: ['no-resolve'] },
    { name: 'rest', file: '.rest.list', behavior: 'classical', format: 'text' }
]

const splitParts = name => {
    const rulesDir = path.join(sourceRoot, 'dist', 'rules')
    const listPath = path.join(rulesDir, `${name}.list`)
    if (!fs.existsSync(listPath)) return null
    if (fs.statSync(listPath).size < SPLIT_MIN_BYTES) return null
    const parts = SPLIT_PARTS
        .filter(part => fs.existsSync(path.join(rulesDir, 'parts', `${name}${part.file}`)))
        .map(({ name, behavior, format, params }) => (params ? { name, behavior, format, params } : { name, behavior, format }))
    return parts.length ? parts : null
}

const ruleProviders = {}
const rules = []
const clashRuleSets = {}
for (const rule of policy.rules || []) {
    if (rule.provider) {
        const name = rule.provider
        const policyName = displayName(rule.policy)
        for (const variant of [name, `${name}-cdn`]) {
            const cdn = variant !== name
            ruleProviders[variant] = {
                type: 'http',
                behavior: 'classical',
                format: 'text',
                interval: 86400,
                path: `./ruleset/${variant}.list`,
                url: providerUrl(name, cdn)
            }
            rules.push(`RULE-SET,${variant},${policyName}`)
        }
        const parts = splitParts(name)
        if (parts) clashRuleSets[name] = { parts }
    } else if (rule.geoip) {
        rules.push(`GEOIP,${rule.geoip},${displayName(rule.policy)}`)
    } else if (rule.raw) {
        rules.push(renameRawRule(rule.raw))
    }
}

// DNS-only rule-sets: personal-rules profile.yaml registers them as
// rule-providers and points dns.fake-ip-filter at them (rule-set:<name>);
// they are not matched by the rules section. mihomo accepts both the raw and
// the jsDelivr source, matching how every other rule-set is registered.
const DNS_ONLY_RULESETS = ['fakeip-filter', 'trackers']
for (const name of DNS_ONLY_RULESETS) {
    for (const variant of [name, `${name}-cdn`]) {
        const cdn = variant !== name
        ruleProviders[variant] = {
            type: 'http',
            behavior: 'classical',
            format: 'text',
            interval: 86400,
            path: `./ruleset/${variant}.list`,
            url: providerUrl(name, cdn)
        }
    }
}

const presets = {
    personal: {
        name: '个人规则（全量规则集）',
        description: 'Njryadmin/personal-rules 分组与规则顺序：RULE-SET 引用远端规则集（raw + jsDelivr 双源），需 mihomo / Clash.Meta 等支持 rule-providers 的客户端；nodeFilter 会先剔除订阅里的信息类伪节点（官网/客服邮箱/剩余流量/套餐到期等）。🚀 Select 收纳全部节点，Proxies / Proxy / 各业务组均以它为候选；所有 url-test 组统一 http://www.gstatic.com/generate_204（interval 300、tolerance 150）。',
        nodeFilter: NODE_FILTER,
        groups,
        ruleProviders,
        rules,
        ...(Object.keys(clashRuleSets).length ? { clashRuleSets } : {})
    }
}

const text = `${JSON.stringify({ presets }, null, 2)}\n`.replace(/\r?\n/g, '\r\n')
fs.mkdirSync(path.dirname(outputFile), { recursive: true })
fs.writeFileSync(outputFile, text)
console.log(`Wrote ${path.relative(process.cwd(), outputFile)}: ${groups.length} groups, ${Object.keys(ruleProviders).length} rule-providers, ${rules.length} rules`)
