import assert from 'node:assert/strict'
import yaml from 'js-yaml'
import { TARGET_DEFINITIONS } from '../shared/targets.js'
import { FAMILY_NODE_TYPES, familySupportsSsPlugin, familySupportsTransport, familySupportsTuic } from '../shared/protocols.js'
import { parseSubscription, base64, addEmoji } from '../server/utils/parsers.js'
import { convertToTarget, convertToTargetDetailed } from '../server/utils/converters.js'
import { dedupeNodes } from '../server/utils/nodes.js'
import { contentTypeForTarget, extensionForTarget } from '../server/utils/targets.js'

const b64 = value => Buffer.from(value).toString('base64')
const publicKey = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64url')
const uuid = 'a3c194e2-30de-4112-a6eb-5933bef7ef67'

const fixtures = [
    'ss://YWVzLTI1Ni1nY206cGFzc3dvcmQ=@example.com:8388/?plugin=obfs-local%3Bobfs%3Dhttp%3Bobfs-host%3Dexample.com#Duplicate',
    'ssr://ZXhhbXBsZS5jb206ODM4ODpvcmlnaW46YWVzLTI1Ni1jZmI6cGxhaW46Y0dGemMzZHZjbVE9Lz9yZW1hcmtzPVUxTlM=',
    `vmess://${b64(JSON.stringify({
        v: '2',
        ps: 'Duplicate',
        add: 'example.com',
        port: '443',
        id: uuid,
        aid: '0',
        net: 'ws',
        host: 'ws.example.com',
        path: '/ws',
        tls: 'tls'
    }))}`,
    `vless://${uuid}@example.com:443?encryption=none&type=tcp&security=reality&sni=www.microsoft.com&fp=chrome&pbk=${publicKey}&sid=abcd1234&flow=xtls-rprx-vision#VLESS-Reality`,
    'trojan://pass%3Aword@example.com:443?sni=example.com#Trojan',
    'hysteria://example.com:443?auth=password&upmbps=100&downmbps=100&alpn=h3&peer=example.com#Hysteria',
    'hysteria2://pass%3Aword@example.com:443?sni=example.com&obfs=salamander&obfs-password=obfspass#Hysteria2',
    `tuic://${uuid}:password@example.com:443?congestion_control=bbr&alpn=h3&sni=example.com#TUIC`,
    'snell://psk@example.com:443?version=3&obfs=http&obfs-host=example.com#Snell',
    'http://user:pass@example.com:8080#HTTP',
    'socks5://user:pass@example.com:1080#SOCKS5',
    'anytls://pass%3Aword@example.com:443?sni=example.com&alpn=h2,http/1.1&fp=chrome&insecure=1#AnyTLS',
    'ss://YWVzLTI1Ni1nY206cGFzc3dvcmQ=@example.com:70000#Invalid-Port'
]

const nodes = parseSubscription(fixtures.join('\n'))
assert.deepEqual(nodes.map(node => node.type), [
    'ss',
    'ssr',
    'vmess',
    'vless',
    'trojan',
    'hysteria',
    'hysteria2',
    'tuic',
    'snell',
    'http',
    'socks5',
    'anytls'
])

const ss = nodes.find(node => node.type === 'ss')
assert.equal(ss.plugin, 'obfs-local')
assert.deepEqual(ss.pluginOpts, { mode: 'http', host: 'example.com' })
assert.equal(nodes.find(node => node.type === 'trojan').password, 'pass:word')
assert.equal(nodes.find(node => node.type === 'hysteria2').password, 'pass:word')
assert.equal(nodes.find(node => node.type === 'anytls').password, 'pass:word')

// The personal preset routes the China / ad / adult / private rule-sets
// through DIRECT or REJECT, so the DNS policy layer mirrors them. The mixed
// rule-sets are split into parts, so the DNS policy references the domain
// part and the classical rest part; the ipcidr parts hold addresses only and
// cannot take part in a domain based policy.
const DOMESTIC_DNS = ['223.5.5.5', '119.29.29.29', 'https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query']
const DIRECT_RULE_SETS = [
    'private', 'private-cdn',
    'ads-domain', 'ads-rest', 'ads-cdn-domain', 'ads-cdn-rest',
    'adult', 'adult-cdn',
    'networktest', 'networktest-cdn',
    'cn-domain', 'cn-rest', 'cn-cdn-domain', 'cn-cdn-rest',
    'cnip-rest', 'cnip-cdn-rest'
]

for (const target of TARGET_DEFINITIONS) {
    const { content: output, report } = convertToTargetDetailed(nodes, target.id, {
        udp: true,
        skipCert: false,
        rulePreset: 'personal'
    })
    assert.ok(output.trim(), `${target.id} should produce a non-empty result`)
    assert.doesNotMatch(output, /\bundefined\b/, `${target.id} should not serialize undefined values`)

    if (target.format === 'yaml') {
        const config = yaml.load(output.replace(/^#.*\n/gm, ''))
        assert.ok(Array.isArray(config.proxies) && config.proxies.length, `${target.id} proxies missing`)
        assertUnique(config.proxies.map(proxy => proxy.name), `${target.id} proxy names`)
        assert.ok(config.proxies.every(proxy => target.nodeTypes.includes(normalizeOutputType(proxy.type))))

        const dns = config.dns
        assert.ok(dns && dns.enable === true, `${target.id} dns should be enabled`)
        assert.equal(dns.ipv6, false, `${target.id} dns should disable IPv6`)
        assert.equal(dns['enhanced-mode'], 'fake-ip', `${target.id} dns should use fake-ip`)
        assert.equal(dns['fake-ip-range'], '198.18.0.1/16', `${target.id} dns fake-ip range`)
        const isMihomo = ['clashmeta', 'mihomo', 'clashverge', 'clashnyanpasu', 'flclash'].includes(target.id)
        if (isMihomo) {
            // mihomo-family: DNS pipeline from the linux.do DNS guide, tuned to
            // the preset's own routing rules (the personal preset ships rule
            // providers, so the fake-ip filter mirrors them).
            assert.equal(dns.listen, '0.0.0.0:1053')
            assert.equal(dns['fake-ip-filter-mode'], 'blacklist')
            assert.deepEqual(dns['fake-ip-filter'], [
                'rule-set:fakeip-filter',
                'rule-set:trackers',
                '+.lan',
                '+.local',
                '+.in-addr.arpa'
            ])
            assert.equal(dns['cache-algorithm'], 'arc')
            assert.deepEqual(dns['default-nameserver'], ['223.5.5.5', '119.29.29.29'])
            assert.deepEqual(dns['proxy-server-nameserver'], ['223.5.5.5', '119.29.29.29'])
            assert.deepEqual(dns['direct-nameserver'], DOMESTIC_DNS)
            assert.equal(dns['direct-nameserver-follow-policy'], true)
            assert.deepEqual(dns['nameserver-policy'], {
                '+.lan': DOMESTIC_DNS,
                '+.local': DOMESTIC_DNS,
                '+.in-addr.arpa': DOMESTIC_DNS,
                ...Object.fromEntries(DIRECT_RULE_SETS.map(name => [`rule-set:${name}`, DOMESTIC_DNS]))
            })
            assert.deepEqual(dns.nameserver, ['https://8.8.8.8/dns-query#RULES', 'https://1.1.1.1/dns-query#RULES'])
            // No fallback servers are configured, so mihomo ignores
            // fallback-filter entirely; emitting it would be dead config.
            assert.equal(dns.fallback, undefined)
            assert.equal(dns['fallback-filter'], undefined)
            assert.equal(dns['prefer-h3'], false)
            assert.equal(dns['respect-rules'], false)
            assert.equal(dns['use-hosts'], true)
            assert.equal(dns['use-system-hosts'], true)
            // The DoH endpoints of direct-nameserver are pinned in `hosts`.
            assert.deepEqual(config.hosts, {
                'dns.alidns.com': ['223.5.5.5', '223.6.6.6'],
                'doh.pub': ['120.53.53.53', '1.12.12.12']
            })

            const sniffer = config.sniffer
            assert.ok(sniffer, `${target.id} should emit sniffer`)
            assert.equal(sniffer.enable, true)
            assert.equal(sniffer['force-dns-mapping'], true)
            assert.equal(sniffer['parse-pure-ip'], true)
            assert.equal(sniffer['override-destination'], false)
            assert.deepEqual(sniffer.sniff.HTTP.ports, [80, '8080-8880'])
            assert.deepEqual(sniffer.sniff.TLS.ports, [443, 8443])
            assert.deepEqual(sniffer.sniff.QUIC.ports, [443, 8443])
            assert.ok(sniffer['skip-dst-address'].includes('192.168.0.0/16'))
            assert.ok(sniffer['skip-dst-address'].includes('149.154.160.0/20'))
        } else {
            // Stash / classic Clash keep the conservative fake-ip + fallback-filter block.
            assert.equal(config.sniffer, undefined, `${target.id} should not emit mihomo sniffer`)
            assert.deepEqual(dns['fake-ip-filter'], ['*.lan', '*.local', 'localhost.ptlogin2.qq.com'])
            assert.deepEqual(dns['default-nameserver'], ['223.5.5.5', '119.29.29.29'])
            assert.deepEqual(dns.nameserver, ['https://223.5.5.5/dns-query', 'https://1.12.12.12/dns-query'])
            assert.deepEqual(dns.fallback, ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'])
            assert.deepEqual(dns['fallback-filter'], { geoip: true, 'geoip-code': 'CN', ipcidr: ['240.0.0.0/4'] })
            assert.equal(dns['respect-rules'], undefined, `${target.id} dns should not use respect-rules`)
            if (target.id === 'clash') {
                assert.equal(dns['proxy-server-nameserver'], undefined, 'classic Clash has no proxy-server-nameserver')
            } else {
                assert.deepEqual(dns['proxy-server-nameserver'], ['223.5.5.5', '119.29.29.29'])
            }
        }
    }

    if (target.format === 'json') {
        const config = JSON.parse(output)
        const nodeOutbounds = config.outbounds.filter(outbound => !['selector', 'urltest', 'direct', 'block'].includes(outbound.type))
        assert.ok(nodeOutbounds.length, `${target.id} outbounds missing`)
        assertUnique(config.outbounds.map(outbound => outbound.tag), `${target.id} outbound tags`)
        assert.ok(config.route.final, `${target.id} should carry a final outbound`)
        const tags = new Set(config.outbounds.map(outbound => outbound.tag))
        assert.ok(tags.has(config.route.final), `${target.id} final outbound must exist`)
    }

    if (target.id === 'shadowrocket') {
        // Shadowrocket switches to a Surge-compatible CONF profile when a rule
        // preset is requested; without one it stays Base64 share links.
        assert.match(output, /^\[General\]$/m, 'shadowrocket CONF should define [General]')
        assert.match(output, /^\[Proxy\]$/m, 'shadowrocket CONF should define [Proxy]')
        assert.match(output, /^\[Proxy Group\]$/m, 'the personal preset keeps the groups that can still switch')
        assert.match(output, /^\[Rule\]$/m, 'shadowrocket CONF should define [Rule]')
        assert.match(output, /^\[URL Rewrite\]$/m, 'shadowrocket CONF should define [URL Rewrite]')
        assert.match(output, /^\^https\?:\/\/\(www\.\)\?g\.cn https:\/\/www\.google\.com 302$/m, 'g.cn should 302 to google.com')
        assert.match(output, /^\^https\?:\/\/\(www\.\)\?google\.cn https:\/\/www\.google\.com 302$/m, 'google.cn should 302 to google.com')
        assert.match(output, /^dns-server = https:\/\/doh\.pub\/dns-query,https:\/\/dns\.alidns\.com\/dns-query,223\.5\.5\.5,119\.29\.29\.29$/m, 'shadowrocket [General] should prefer domestic DoH with plain fallback')
        assert.match(output, /^fallback-dns-server = https:\/\/1\.1\.1\.1\/dns-query#proxy$/m, 'shadowrocket [General] should set fallback-dns-server via proxy')
        assert.match(output, /^tun-excluded-routes = .*192\.168\.0\.0\/16.*$/m, 'shadowrocket [General] should exclude private ranges from TUN')
        assert.match(output, /^ipv6 = false$/m, 'shadowrocket [General] should disable IPv6')
        assert.match(output, /^prefer-ipv6 = false$/m, 'shadowrocket [General] should not prefer IPv6')
        assert.match(output, /^dns-direct-system = false$/m, 'shadowrocket [General] should not resolve direct domains via system DNS')
        assert.match(output, /^dns-direct-fallback-proxy = true$/m, 'shadowrocket [General] should retry failed direct lookups via proxy')
        assert.match(output, /^private-ip-answer = true$/m, 'shadowrocket [General] should accept private IP answers for LAN domains')
        assert.doesNotMatch(output, /^(?:direct|proxy)-dns-server =/m, 'shadowrocket [General] should only carry documented DNS keys')
        assert.ok(output.split('\n').every(line => !line.startsWith('undefined')), 'shadowrocket CONF should not start a line with undefined')
        assert.doesNotMatch(output, /^SSR = /m, 'SSR has no Shadowrocket local node syntax')
        assert.doesNotMatch(output, /^VLESS-Reality = /m, 'VLESS Reality has no Shadowrocket local node syntax')
        // Everything the client cannot express is reported in the header.
        assert.match(output, /^# Skipped nodes: /m, 'shadowrocket CONF should report skipped nodes')
        assert.match(output, /HYSTERIA not supported by Shadowrocket 1/, 'hysteria is not part of the Shadowrocket profile')
        assert.match(output, /SSR 1/, 'SSR has no Shadowrocket local node syntax')
        assert.match(output, /VLESS Reality 1/, 'VLESS Reality has no Shadowrocket local node syntax')
    } else if (target.format === 'base64') {
        const decoded = base64.decode(output)
        assert.ok(decoded.split('\n').every(line => line.includes('://')))
        const roundTrip = parseSubscription(decoded)
        assert.ok(roundTrip.length, `${target.id} share links should parse again`)
        assert.ok(roundTrip.every(node => target.nodeTypes.includes(node.type)))
    }

    if (['conf', 'text'].includes(target.format)) {
        assert.ok(output.split('\n').some(line => line.includes('=')))
    }

    // Every target reports what it could not express instead of dropping it
    // silently.
    assert.ok(report.skipped instanceof Map, `${target.id} should carry a skip report`)
    assert.ok(report.degraded instanceof Map, `${target.id} should carry a degrade report`)
}

// Shadowrocket CONF profile: local node lines, policy groups and rules.
const shadowrocket = convertToTarget(nodes, 'shadowrocket', { udp: true, skipCert: false, rulePreset: 'personal' })
assert.match(shadowrocket, /^Duplicate = ss,example\.com,8388,password=password,method=aes-256-gcm,obfs=http,obfs-host=example\.com$/m)
assert.match(
    shadowrocket,
    new RegExp(`^Duplicate #2 = vmess,example\\.com,443,password=${uuid},alterId=0,method=auto,tls=true,peer=ws\\.example\\.com,obfs=websocket,obfs-uri=/ws,obfs-host=ws\\.example\\.com$`, 'm'),
    'VMess WebSocket node line'
)
assert.match(shadowrocket, /^Trojan = trojan,example\.com,443,password=pass:word,peer=example\.com$/m)
assert.match(shadowrocket, /^Hysteria2 = hysteria2,example\.com,443,auth=pass:word,peer=example\.com,obfsParam=obfspass,udp=1$/m)
assert.match(shadowrocket, new RegExp(`^TUIC = tuic,example\\.com,443,user=${uuid},password=password,peer=example\\.com,alpn=h3,udp=1$`, 'm'))
assert.match(shadowrocket, /^Snell = snell,example\.com,443,password=psk,obfs=http,obfs-host=example\.com,udp=1$/m)
assert.match(shadowrocket, /^HTTP = http,example\.com,8080,user,pass$/m)
assert.match(shadowrocket, /^SOCKS5 = socks5,example\.com,1080,user,pass$/m)
assert.match(shadowrocket, /^AnyTLS = anytls,example\.com,443,password=pass:word,peer=example\.com,alpn=h2\|http\/1.1,allowInsecure=1$/m)
// The personal preset keeps the four groups that can still switch; every
// other group collapses into a single builtin policy and is dropped.
assert.doesNotMatch(shadowrocket, /^🚀 Select = /m, 'the unreferenced all-node Select group is not emitted')
assert.doesNotMatch(shadowrocket, /^🌐 Other = /m, 'the unreferenced url-test Other group is not emitted')
assert.doesNotMatch(shadowrocket, /.*= url-test,/m, 'unreferenced url-test groups are not emitted')
assert.match(shadowrocket, /^GEOIP,CN,DIRECT$/m)
assert.match(shadowrocket, /^FINAL,PROXY$/m, 'MATCH becomes FINAL and its deleted group becomes PROXY')
assert.ok(
    shadowrocket.indexOf('[URL Rewrite]\n^https?://(www.)?g.cn https://www.google.com 302\n^https?://(www.)?google.cn https://www.google.com 302') > shadowrocket.indexOf('[Rule]'),
    'URL Rewrite rules follow the [Rule] section'
)
assert.doesNotMatch(shadowrocket, /^MATCH,/m, 'Shadowrocket uses FINAL instead of MATCH')
assert.doesNotMatch(shadowrocket, /NETWORK,/, 'logical rules must not keep the mihomo NETWORK keyword')
assert.equal(extensionForTarget('shadowrocket', { rulePreset: 'personal' }), 'conf')
assert.equal(extensionForTarget('shadowrocket'), 'txt')
assert.match(contentTypeForTarget('shadowrocket', { rulePreset: 'personal' }), /^text\/plain/)

// personal preset: RULE-SET provider names resolve to their URLs, the raw
// GitHub source of every rule-set is dropped in favour of its jsDelivr mirror
// (unreachable from mainland China), and the AND rule uses PROTOCOL.
const shadowrocketPersonal = convertToTarget(nodes, 'shadowrocket', { udp: true, skipCert: false, rulePreset: 'personal' })
assert.match(shadowrocketPersonal, /^RULE-SET,https:\/\/cdn\.jsdelivr\.net\/gh\/Njryadmin\/personal-rules@main\/dist\/rules\/ai\.list,PROXY$/m)
assert.doesNotMatch(shadowrocketPersonal, /raw\.githubusercontent\.com/, 'raw GitHub rule-set URLs are replaced by their jsDelivr mirror')
assert.equal(
    shadowrocketPersonal.split('\n').filter(line => line.startsWith('RULE-SET,')).length,
    16,
    'one jsDelivr line per rule-set, no raw duplicates'
)
assert.doesNotMatch(shadowrocketPersonal, /^RULE-SET,ai,/m, 'RULE-SET must reference provider URLs, not provider names')
// The binary .mrs rule-sets are only for the mihomo family: Shadowrocket
// reads the classical text and must never see a .mrs URL.
assert.doesNotMatch(shadowrocketPersonal, /\.mrs/, 'Shadowrocket must not reference the binary .mrs rule-sets')
assert.match(
    shadowrocketPersonal,
    /^RULE-SET,https:\/\/cdn\.jsdelivr\.net\/gh\/Njryadmin\/personal-rules@main\/dist\/rules\/microsoft\.list,🪟 Microsoft$/m,
    'Shadowrocket keeps the classical .list rule-sets'
)
assert.match(shadowrocketPersonal, /^AND,\(\(PROTOCOL,UDP\),\(DST-PORT,443\)\),REJECT$/m)
assert.match(shadowrocketPersonal, /^DST-PORT,1-79,🔌 NonstandardPort$/m)
assert.match(shadowrocketPersonal, /^FINAL,PROXY$/m, 'MATCH becomes FINAL and its deleted group becomes PROXY')
for (const groupName of ['🚀 Proxies', '🚀 Select', '🛰️ Proxy', '🤖 AI', '📲 Telegram', '🎥 Streaming', '💬 Social', '💳 Payment', '🔍 Google']) {
    assert.doesNotMatch(
        shadowrocketPersonal,
        new RegExp(`^${groupName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} = `, 'm'),
        `${groupName} collapses into its single builtin policy and is not emitted`
    )
}
for (const groupName of ['🪟 Microsoft', '🍎 Apple', '🎮 Game', '🔌 NonstandardPort']) {
    const line = shadowrocketPersonal.split('\n').find(item => item.startsWith(`${groupName} = `))
    assert.equal(line, `${groupName} = select,DIRECT,PROXY`, `${groupName} keeps DIRECT first and can flip to PROXY`)
}
assert.equal(
    shadowrocketPersonal.split('[Proxy Group]\n')[1].split('\n\n[Rule]')[0].split('\n').length,
    4,
    'only the four switchable groups are emitted'
)
assert.ok(
    shadowrocketPersonal.split('\n').indexOf('DOMAIN,self.events.data.microsoft.com,DIRECT') <
    shadowrocketPersonal.split('\n').indexOf('RULE-SET,https://cdn.jsdelivr.net/gh/Njryadmin/personal-rules@main/dist/rules/ai.list,PROXY'),
    'self.events.data.microsoft.com must be forced DIRECT before the AI rule-set'
)
assert.doesNotMatch(shadowrocketPersonal, /^.+= select,(?!PROXY$|DIRECT,PROXY$|DIRECT$|REJECT$)/m, 'every Shadowrocket select group carries one or two choices only')
assert.ok(shadowrocketPersonal.split('\n').indexOf('FINAL,PROXY') > shadowrocketPersonal.split('\n').indexOf('AND,((PROTOCOL,UDP),(DST-PORT,443)),REJECT'))
// Dropping the shell groups must never leave a rule pointing at a name that
// no longer exists: every policy token is a builtin or an emitted group.
const personalGroupNames = new Set(
    shadowrocketPersonal.split('[Proxy Group]\n')[1].split('\n\n[Rule]')[0].split('\n').map(line => line.split(' = ')[0])
)
for (const ruleLine of shadowrocketPersonal.split('[Rule]\n')[1].split('\n\n[URL Rewrite]')[0].split('\n')) {
    const tokens = ruleLine.split(',').map(token => token.trim()).filter(Boolean)
    const tail = tokens[tokens.length - 1] === 'no-resolve' ? tokens[tokens.length - 2] : tokens[tokens.length - 1]
    assert.ok(
        ['DIRECT', 'REJECT', 'PROXY'].includes(tail) || personalGroupNames.has(tail),
        `rule policy must exist in the emitted config: ${ruleLine}`
    )
}
// Nodes whose local syntax is unknown are skipped and reported in the header.
const shadowrocketOnlyReality = convertToTarget(nodes.filter(node => node.type === 'vless'), 'shadowrocket', { rulePreset: 'personal' })
assert.equal(shadowrocketOnlyReality, '', 'a subscription with only VLESS Reality nodes cannot build a Shadowrocket CONF profile')

// classic Clash: no VLESS / Hysteria / TUIC / AnyTLS / Snell, and no
// rule-provider support, so the RULE-SET rules are degraded away.
const clash = yaml.load(convertToTarget(nodes, 'clash', { rulePreset: 'personal' }).replace(/^#.*\n/gm, ''))
assert.ok(!clash.proxies.some(proxy => proxy.type === 'vless'))
assert.equal(clash['rule-providers'], undefined, 'classic Clash cannot load rule-providers')
assert.ok(!clash.rules.some(rule => rule.startsWith('RULE-SET,')), 'classic Clash cannot use RULE-SET rules')
assert.ok(!clash.rules.some(rule => rule.startsWith('AND,')), 'classic Clash has no logical rules')
assert.match(clash.rules[clash.rules.length - 1], /^MATCH,/)
const clashReport = convertToTargetDetailed(nodes, 'clash', { rulePreset: 'personal' }).report
assert.ok(clashReport.degraded.get('RULE-SET rules not supported by Clash (classic)') > 0)
assert.ok(clashReport.degraded.get('logical rules not supported by Clash (classic)') > 0)
assert.equal(convertToTarget(nodes.filter(node => node.type === 'vless'), 'clash'), '')

const mihomo = yaml.load(convertToTarget(nodes, 'mihomo', { rulePreset: 'personal' }).replace(/^#.*\n/gm, ''))
assert.ok(mihomo.proxies.some(proxy => proxy.type === 'vless' && proxy['reality-opts']))
assert.ok(mihomo.proxies.some(proxy => proxy.type === 'ss' && proxy.plugin === 'obfs'))
assertUnique(mihomo.proxies.map(proxy => proxy.name), 'Mihomo duplicate names')

const stash = yaml.load(convertToTarget(nodes, 'stash', { rulePreset: 'personal' }).replace(/^#.*\n/gm, ''))
assert.ok(stash.proxies.some(proxy => proxy.type === 'hysteria' && proxy['up-speed'] === 100))
assert.ok(stash.proxies.some(proxy => proxy.type === 'hysteria2' && proxy.auth === 'pass:word'))

const surge = convertToTarget(nodes, 'surge')
assert.match(surge, /HTTP = http, example\.com, 8080, user, pass/)
assert.match(surge, /SOCKS5 = socks5, example\.com, 1080, user, pass/)
assert.doesNotMatch(surge, /HTTP =[^\n]*username=/)
assert.doesNotMatch(surge, /SOCKS5 =[^\n]*username=/)
assert.match(surge, /salamander-password=obfspass/)
assert.doesNotMatch(surge, / = tuic,/, 'Surge must not emit TUIC v5 credentials as a v4 token')
assert.match(surge, /^# Skipped nodes: /m, 'Surge reports what it cannot express')
assert.match(surge, /TUIC v5 not supported by Surge 1/)

const surfboard = convertToTarget(nodes, 'surfboard')
assert.doesNotMatch(surfboard, / = tuic,/)

const qx = convertToTarget(nodes, 'quantumultx')
assert.match(qx, new RegExp(`reality-base64-pubkey=${publicKey}`))
assert.match(qx, /anytls=example\.com:443/)
assert.match(qx, /obfs=http/)
assert.match(qx, /obfs-host=example\.com/)
assert.match(qx, /^# Skipped nodes: /m, 'Quantumult X reports what it cannot express')

const loon = convertToTarget(nodes, 'loon')
assert.match(loon, /obfs-name=http/)
assert.match(loon, /obfs-host=example\.com/)
assert.doesNotMatch(loon, /reality=true/)
assert.match(loon, /public-key=/)
assert.match(loon, /^# Skipped nodes: /m, 'Loon reports what it cannot express')

const surgeTuicV4 = convertToTarget([{
    type: 'tuic',
    name: 'TUIC-v4',
    server: 'example.com',
    port: 443,
    token: 'v4-token',
    alpn: ['h3'],
    sni: 'example.com'
}], 'surge')
assert.match(surgeTuicV4, /token=v4-token/)

// sing-box: snell is officially supported (version 4 or 6 only) and the
// personal preset is translated into route rules and remote rule-sets.
const singBox = JSON.parse(convertToTarget(nodes, 'singbox', { rulePreset: 'personal' }))
assert.ok(singBox.outbounds.some(outbound => outbound.type === 'vless' && outbound.tls?.reality?.enabled))
assert.ok(singBox.outbounds.some(outbound => outbound.type === 'shadowsocks' && outbound.plugin === 'obfs-local'))
assert.ok(singBox.outbounds.some(outbound => outbound.type === 'block'), 'REJECT needs a block outbound')
assert.equal(singBox.route.rule_set.length, 16, 'the personal preset references 16 sing-box rule-sets')
for (const ruleSet of singBox.route.rule_set) {
    assert.equal(ruleSet.type, 'remote')
    assert.equal(ruleSet.format, 'binary')
    assert.equal(ruleSet.download_detour, 'proxy')
    assert.match(ruleSet.url, /^https:\/\/cdn\.jsdelivr\.net\/gh\/Njryadmin\/personal-rules@main\/dist\/rules\/[a-z-]+\.srs$/)
}
// The binary .mrs rule-sets are a mihomo-only optimisation: sing-box keeps
// reading its own .srs binaries, including for the sets that mihomo loads as
// .mrs.
const singBoxRuleSetTags = new Set(singBox.route.rule_set.map(ruleSet => ruleSet.tag))
for (const tag of ['networktest', 'microsoft']) {
    assert.ok(singBoxRuleSetTags.has(tag), `sing-box should keep the ${tag} rule-set`)
}
assert.ok(
    singBox.route.rule_set.every(ruleSet => !ruleSet.url.endsWith('.mrs')),
    'sing-box must not reference the mihomo .mrs rule-sets'
)
const singBoxTags = new Set(singBox.outbounds.map(outbound => outbound.tag))
for (const rule of singBox.route.rules) {
    assert.ok(singBoxTags.has(rule.outbound), `sing-box rule must point at an existing outbound: ${JSON.stringify(rule)}`)
}
assert.ok(singBox.route.rules.some(rule => rule.rule_set?.includes('ads') && rule.outbound === 'block'))
assert.ok(singBox.route.rules.some(rule => rule.network?.[0] === 'udp' && rule.port?.[0] === 443), 'the Clash AND rule becomes one rule with both conditions')
assert.ok(singBox.route.rules.some(rule => rule.port_range?.includes('1:79')))
assert.equal(singBox.route.final, '🚀 Proxies')
const singBoxSnell = JSON.parse(convertToTarget([
    { type: 'snell', name: 'Snell4', server: 'example.com', port: 443, psk: 'psk', version: 4, obfs: 'http', obfsHost: 'example.com' }
], 'singbox'))
assert.ok(singBoxSnell.outbounds.some(outbound => outbound.type === 'snell' && outbound.version === 4 && outbound.obfs_mode === 'http'))
const singBoxSnellReport = convertToTargetDetailed([
    { type: 'snell', name: 'Snell3', server: 'example.com', port: 443, psk: 'psk', version: 3 }
], 'singbox').report
assert.match(
    [...singBoxSnellReport.skipped.keys()][0],
    /Snell version 3 not supported by sing-box/,
    'sing-box only speaks the Snell version 4 and 6 wire protocols'
)

// The capability model is the single source of truth: the node types a
// target declares are exactly the ones its family can render.
for (const target of TARGET_DEFINITIONS) {
    const familyTypes = FAMILY_NODE_TYPES[target.family] || []
    for (const type of target.nodeTypes) {
        assert.ok(familyTypes.includes(type), `${target.id} declares ${type}, which its family (${target.family}) cannot render`)
    }
    if (target.family !== 'share') {
        assert.deepEqual(target.nodeTypes, familyTypes, `${target.id} should declare the node types of its family`)
    }
}
assert.ok(familySupportsTransport('mihomo', 'grpc'))
assert.ok(!familySupportsTransport('surge', 'grpc'))
assert.ok(familySupportsSsPlugin('mihomo', 'obfs-local'))
assert.ok(familySupportsSsPlugin('clash', 'obfs-local'), 'obfs-local is the same plugin as obfs')
assert.ok(!familySupportsSsPlugin('surge', 'v2ray-plugin'))
assert.ok(familySupportsTuic('mihomo', { token: 'x' }))
assert.ok(familySupportsTuic('mihomo', { uuid: 'x', password: 'y' }))
assert.ok(!familySupportsTuic('surge', { uuid: 'x', password: 'y' }), 'Surge only speaks TUIC v4')
assert.ok(familySupportsTuic('singbox', { uuid: 'x', password: 'y' }))
assert.ok(!familySupportsTuic('singbox', { token: 'x' }), 'sing-box only speaks TUIC v5')

const dedupeFixture = [
    { type: 'vmess', name: 'A', server: 'same.example.com', port: 443, uuid: 'uuid-a' },
    { type: 'vmess', name: 'B', server: 'same.example.com', port: 443, uuid: 'uuid-b' },
    { type: 'vmess', name: 'A copy', server: 'same.example.com', port: 443, uuid: 'uuid-a' }
]
assert.equal(dedupeNodes(dedupeFixture).length, 2, 'different credentials must not be deduplicated')

const clashNodes = parseSubscription(`
proxies:
  - name: AnyTLS-YAML
    type: anytls
    server: example.com
    port: 443
    password: password
    sni: example.com
    client-fingerprint: chrome
`)
assert.equal(clashNodes[0]?.type, 'anytls')

const singBoxNodes = parseSubscription(JSON.stringify({
    outbounds: [{
        tag: 'AnyTLS-JSON',
        type: 'anytls',
        server: 'example.com',
        server_port: 443,
        password: 'password',
        tls: { enabled: true, server_name: 'example.com', utls: { enabled: true, fingerprint: 'chrome' } }
    }]
}))
assert.equal(singBoxNodes[0]?.type, 'anytls')

assert.equal(addEmoji('香港 01'), '🇭🇰 香港 01')
assert.equal(addEmoji('香港01'), '🇭🇰 香港01')
assert.equal(addEmoji('日本 02'), '🇯🇵 日本 02')
assert.equal(addEmoji('新加坡 03'), '🇸🇬 新加坡 03')
assert.equal(addEmoji('美国 05'), '🇺🇸 美国 05')
assert.equal(addEmoji('Hong Kong 01'), '🇭🇰 Hong Kong 01')
assert.equal(addEmoji('HK-01'), '🇭🇰 HK-01')
assert.equal(addEmoji('Australia 08'), '🇦🇺 Australia 08')
assert.equal(addEmoji('🇭🇰 香港 06'), '🇭🇰 香港 06')
assert.equal(addEmoji('Unknown 09'), '🌐 Unknown 09')
assert.equal(addEmoji('🌐 [China] 中国澳门稳定'), '🇲🇴 [China] 中国澳门稳定', '🌐 placeholder should be replaced by the Macau flag')
assert.equal(addEmoji('🌐 [Malaysia] 马来西亚稳定'), '🇲🇾 [Malaysia] 马来西亚稳定', '🌐 placeholder should be replaced by the Malaysia flag')
assert.equal(addEmoji('🌐 Unknown 09'), '🌐 Unknown 09', 'unknown 🌐 nodes stay untouched')
assert.equal(addEmoji('澳门 01'), '🇲🇴 澳门 01')
assert.equal(addEmoji('Malaysia 01'), '🇲🇾 Malaysia 01')
assert.equal(addEmoji('中国澳门 01'), '🇲🇴 中国澳门 01', 'Macau must win over China')
assert.equal(addEmoji('中国台湾 01'), '🇹🇼 中国台湾 01', 'Taiwan must win over China')
assert.equal(addEmoji('印度尼西亚 01'), '🇮🇩 印度尼西亚 01', 'Indonesia must win over China')
assert.equal(addEmoji('🌐 [Romania] 罗马尼亚稳定'), '🇷🇴 [Romania] 罗马尼亚稳定', 'Oman must not match Romania')
assert.equal(addEmoji('🌐 [Oman] 阿曼稳定'), '🇴🇲 [Oman] 阿曼稳定')
assert.equal(addEmoji('🌐 [Argentina] 阿根廷稳定'), '🇦🇷 [Argentina] 阿根廷稳定')
assert.equal(addEmoji('Italy 01'), '🇮🇹 Italy 01')
assert.equal(addEmoji('IT-01'), '🇮🇹 IT-01')
assert.equal(addEmoji('join us now'), '🌐 join us now', 'lowercase English words must not match country codes')
assert.equal(addEmoji('🇲🇴 澳门 03'), '🇲🇴 澳门 03', 'existing flags stay unchanged')
console.log(`protocol matrix passed (${TARGET_DEFINITIONS.length} targets)`)

function assertUnique(values, label) {
    assert.equal(new Set(values).size, values.length, `${label} must be unique`)
}

function normalizeOutputType(type) {
    if (type === 'socks') return 'socks5'
    return type
}
