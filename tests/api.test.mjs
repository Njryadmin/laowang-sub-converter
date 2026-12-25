import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import yaml from 'js-yaml'
import { applyRulePreset, filterPresetNodes, getRulePresets } from '../server/utils/rules.js'

const b64 = value => Buffer.from(value).toString('base64')

async function listen(server, host = '127.0.0.1') {
    await new Promise(resolve => server.listen(0, host, resolve))
    return server.address().port
}

async function createTcpNode() {
    const server = net.createServer(socket => {
        socket.on('data', data => socket.write(data))
        socket.on('error', () => {})
    })
    const port = await listen(server)
    return { server, port }
}

async function freePort() {
    const server = net.createServer()
    const port = await listen(server)
    await new Promise(resolve => server.close(resolve))
    return port
}

function request(port, method, requestPath, body = null, headers = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            method,
            path: requestPath,
            headers: {
                ...(body ? { 'Content-Type': 'application/json' } : {}),
                ...headers
            }
        }, res => {
            let data = ''
            res.on('data', chunk => { data += chunk })
            res.on('end', () => resolve({ status: res.statusCode, body: data, headers: res.headers }))
        })
        req.on('error', reject)
        if (body) req.write(JSON.stringify(body))
        req.end()
    })
}

async function waitForBackend(port, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs
    let lastError
    while (Date.now() < deadline) {
        try {
            const res = await request(port, 'GET', '/healthz')
            if (res.status === 200) return
            lastError = new Error(`status ${res.status}`)
        } catch (error) {
            lastError = error
        }
        await new Promise(resolve => setTimeout(resolve, 250))
    }
    throw new Error(`backend did not become ready: ${lastError?.message || 'timeout'}`)
}

async function main() {
    // The rule-preset library keeps exactly one built-in preset: `personal`.
    // The five inline presets (basic / standard / developer / gaming /
    // streaming) were removed.
    const builtInPresets = getRulePresets()
    assert.ok(builtInPresets.some(preset => preset.id === 'personal'), 'the personal preset must be listed')
    for (const removed of ['basic', 'standard', 'developer', 'gaming', 'streaming']) {
        assert.ok(
            !builtInPresets.some(preset => preset.id === removed),
            `the ${removed} preset must no longer be built in`
        )
    }

    // personal preset: nodeFilter drops airport info pseudo-nodes, filter groups
    // without matching nodes are omitted (never filled with every node).
    const personalNames = [
        '🇭🇰 [Hong Kong] 香港1-极速稳定',
        '🌐 [Argentina] 阿根廷稳定',
        'IPLC 01 专线',
        '家宽 01',
        '0.5x 低倍率',
        '🌐 官网：example.com',
        '🌐 客服邮箱：service@example.com',
        '🌐 剩余流量：100.00 GB',
        '🌐 套餐到期：2027-01-01'
    ]
    const keptNodes = filterPresetNodes(personalNames, 'personal')
    assert.deepEqual(keptNodes, personalNames.slice(0, 5), 'personal nodeFilter should drop airport info pseudo-nodes')
    const unitGroups = applyRulePreset(keptNodes, 'personal').proxyGroups
    const unitByName = new Map(unitGroups.map(group => [group.name, group]))
    assert.ok(!unitByName.has('♻️ Auto'), 'personal preset should no longer define the Auto group')
    assert.deepEqual(unitByName.get('🚀 Select').proxies, keptNodes, 'Select (includeAll) lists every kept node')
    assert.deepEqual(unitByName.get('🇭🇰 HongKong').proxies, ['🇭🇰 [Hong Kong] 香港1-极速稳定'])
    assert.deepEqual(unitByName.get('🌐 Other').proxies, ['🌐 [Argentina] 阿根廷稳定', 'IPLC 01 专线'])
    assert.deepEqual(unitByName.get('🏠 HomeBroadband').proxies, ['家宽 01'])
    assert.deepEqual(unitByName.get('💰 LowRate').proxies, ['0.5x 低倍率'])
    assert.ok(!unitByName.get('🚀 Proxies').proxies.includes('♻️ Auto'))
    assert.deepEqual(
        unitByName.get('🚀 Proxies').proxies,
        ['🚀 Select', '🇭🇰 HongKong', '🌐 Other', '🏠 HomeBroadband', '💰 LowRate', 'DIRECT'],
        'Proxies lists Select, matching groups and DIRECT without expanding nodes'
    )
    assert.deepEqual(
        unitByName.get('🛰️ Proxy').proxies,
        unitByName.get('🚀 Proxies').proxies,
        'Proxy mirrors Proxies candidates without referencing it'
    )
    assert.ok(!unitByName.get('🛰️ Proxy').proxies.includes('🚀 Proxies'), 'Proxy must not reference Proxies')
    assert.deepEqual(
        unitByName.get('🤖 AI').proxies,
        ['🚀 Proxies', '🚀 Select', '🇭🇰 HongKong', '🌐 Other', '🏠 HomeBroadband', '💰 LowRate', 'DIRECT']
    )
    for (const missing of ['🇹🇼 Taiwan', '🇯🇵 Japan', '🇸🇬 Singapore', '🇺🇸 United States', '🇰🇷 Korea']) {
        assert.ok(!unitByName.has(missing), `filter group ${missing} without matching nodes should be omitted`)
        assert.ok(!unitByName.get('🚀 Proxies').proxies.includes(missing), `reference to omitted ${missing} should be pruned`)
    }
    const unmatchedByName = new Map(applyRulePreset(['Mock-SS'], 'personal').proxyGroups.map(group => [group.name, group]))
    assert.deepEqual(unmatchedByName.get('🚀 Select').proxies, ['Mock-SS'], 'Select expands every node')
    assert.deepEqual(unmatchedByName.get('🌐 Other').proxies, ['Mock-SS'], 'Other keeps nodes that match no regional group')
    assert.deepEqual(unmatchedByName.get('🚀 Proxies').proxies, ['🚀 Select', '🌐 Other', 'DIRECT'])
    for (const missing of ['🇭🇰 HongKong', '🏠 HomeBroadband', '💰 LowRate']) {
        assert.ok(!unmatchedByName.has(missing), `filter group ${missing} without matches should be omitted, not filled with all nodes`)
    }

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'laowang-api-test-'))
    const onlineA = await createTcpNode()
    const onlineB = await createTcpNode()
    const offlinePort = await freePort()

    const nodes = {
        ss: `ss://${b64('aes-256-gcm:password')}@127.0.0.1:${onlineA.port}#Mock-SS`,
        vmess: `vmess://${b64(JSON.stringify({
            v: '2',
            ps: 'Mock-VMess',
            add: '127.0.0.1',
            port: String(onlineB.port),
            id: 'a3482e88-686a-4a58-8126-99c9df95f12e',
            aid: '0',
            net: 'ws',
            path: '/',
            tls: ''
        }))}`,
        vless: 'vless://a3482e88-686a-4a58-8126-99c9df95f12e@127.0.0.1:443?security=reality&sni=example.com&fp=chrome&pbk=abcdefghijklmnopqrstuvwxyz123456&sid=abcd1234&flow=xtls-rprx-vision&type=tcp#Mock-VLESS',
        anytls: `anytls://password@127.0.0.1:${onlineA.port}?sni=example.com#Mock-AnyTLS`,
        offline: `ss://${b64('aes-256-gcm:password')}@127.0.0.1:${offlinePort}#Mock-Offline`
    }

    const subContent1 = b64([nodes.ss, nodes.vmess, nodes.anytls].join('\n'))
    const subContent2 = b64([nodes.vmess, nodes.offline].join('\n'))

    let lastEncodedRequest = ''
    const subServer = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
        if (req.url === '/sub1') res.end(subContent1)
        else if (req.url === '/sub2') res.end(subContent2)
        else if (req.url === '/health') res.end(b64([nodes.ss, nodes.offline].join('\n')))
        else if (req.url === '/vless-only') res.end(b64(nodes.vless))
        else if (req.url.startsWith('/encoded')) {
            lastEncodedRequest = req.url
            res.end(subContent1)
        }
        else res.end('')
    })
    const subPort = await listen(subServer)
    const appPort = await new Promise(resolve => {
        const server = net.createServer()
        server.listen(0, '127.0.0.1', () => {
            const port = server.address().port
            server.close(() => resolve(port))
        })
    })

    const appProcess = spawn(process.execPath, ['server/index.js'], {
        cwd: process.cwd(),
        env: {
            ...process.env,
            PORT: String(appPort),
            NODE_ENV: 'test',
            ALLOW_PRIVATE_SUBSCRIPTION_URLS: '1',
            DATA_DIR: dataDir
        },
        stdio: ['ignore', 'pipe', 'pipe']
    })

    let stderr = ''
    appProcess.stderr.on('data', data => { stderr += data.toString() })

    try {
        await waitForBackend(appPort)
        const sub1 = `http://127.0.0.1:${subPort}/sub1`
        const sub2 = `http://127.0.0.1:${subPort}/sub2`
        const health = `http://127.0.0.1:${subPort}/health`

        const clash = await request(appPort, 'GET', `/api/convert?target=clashmeta&url=${encodeURIComponent(sub1)}&rulePreset=personal`)
        assert.equal(clash.status, 200, clash.body)
        assert.match(clash.body, /proxies:/)
        assert.match(clash.body, /Mock-SS/)
        assert.match(clash.body, /Mock-AnyTLS/)
        assert.match(clash.body, /^sniffer:$/m, 'mihomo-family targets emit a sniffer block')
        assert.match(clash.body, /^dns:$/m)
        const clashConfig = yaml.load(clash.body.replace(/^#.*\n/gm, ''))
        assert.equal(clashConfig.sniffer.enable, true)
        assert.equal(clashConfig.sniffer['force-dns-mapping'], true)
        assert.equal(clashConfig.sniffer['parse-pure-ip'], true)
        assert.equal(clashConfig.sniffer['override-destination'], false)
        assert.deepEqual(clashConfig.sniffer.sniff, {
            HTTP: { ports: [80, '8080-8880'] },
            TLS: { ports: [443, 8443] },
            QUIC: { ports: [443, 8443] }
        })
        assert.ok(
            clashConfig.sniffer['skip-dst-address'].includes('192.168.0.0/16'),
            'sniffer must skip private destination ranges'
        )
        assert.ok(
            clashConfig.sniffer['skip-dst-address'].includes('149.154.160.0/20'),
            'sniffer must skip the Telegram DC ranges'
        )
        // The DoH endpoints of direct-nameserver are pinned, so a hijacked DNS
        // answer cannot redirect the encrypted DNS path.
        assert.deepEqual(clashConfig.hosts, {
            'dns.alidns.com': ['223.5.5.5', '223.6.6.6'],
            'doh.pub': ['120.53.53.53', '1.12.12.12']
        })
        const clashDns = clashConfig.dns
        assert.equal(clashDns.enable, true)
        assert.equal(clashDns.ipv6, false)
        assert.equal(clashDns['enhanced-mode'], 'fake-ip')
        assert.equal(clashDns['fake-ip-range'], '198.18.0.1/16')
        assert.deepEqual(clashDns['fake-ip-filter'], [
            'rule-set:fakeip-filter',
            'rule-set:trackers',
            '+.lan',
            '+.local',
            '+.in-addr.arpa'
        ])
        assert.deepEqual(clashDns['default-nameserver'], ['223.5.5.5', '119.29.29.29'])
        assert.deepEqual(clashDns['proxy-server-nameserver'], ['223.5.5.5', '119.29.29.29'])
        const domesticDns = ['223.5.5.5', '119.29.29.29', 'https://doh.pub/dns-query', 'https://dns.alidns.com/dns-query']
        assert.deepEqual(clashDns['direct-nameserver'], domesticDns)
        assert.equal(clashDns['direct-nameserver-follow-policy'], true)
        // The personal preset routes its China / ad / adult rule-sets through
        // DIRECT or REJECT, so the policy layer mirrors exactly those. The
        // mixed rule-sets are split into parts, so the policy references the
        // domain part and the classical rest part; the ipcidr parts hold
        // addresses only and cannot take part in a domain based policy.
        const directRuleSets = [
            'private', 'private-cdn',
            'ads-domain', 'ads-rest', 'ads-cdn-domain', 'ads-cdn-rest',
            'adult', 'adult-cdn',
            'networktest', 'networktest-cdn',
            'cn-domain', 'cn-rest', 'cn-cdn-domain', 'cn-cdn-rest',
            'cnip-rest', 'cnip-cdn-rest'
        ]
        assert.deepEqual(
            Object.keys(clashDns['nameserver-policy']),
            ['+.lan', '+.local', '+.in-addr.arpa', ...directRuleSets.map(name => `rule-set:${name}`)]
        )
        for (const [domain, servers] of Object.entries(clashDns['nameserver-policy'])) {
            assert.deepEqual(servers, domesticDns, `${domain} should resolve through domestic DNS`)
        }
        assert.equal(clashDns['nameserver-policy']['rule-set:ai'], undefined, 'proxied rule-sets must not use domestic DNS')
        assert.deepEqual(clashDns.nameserver, ['https://8.8.8.8/dns-query#RULES', 'https://1.1.1.1/dns-query#RULES'])
        // No fallback servers are configured, so mihomo ignores fallback-filter
        // entirely; emitting it would be dead configuration.
        assert.equal(clashDns.fallback, undefined)
        assert.equal(clashDns['fallback-filter'], undefined)
        assert.equal(clashDns['prefer-h3'], false)
        assert.equal(clashDns['respect-rules'], false)
        assert.equal(clashDns['use-hosts'], true)
        assert.equal(clashDns['use-system-hosts'], true)

        const invalidConvertTarget = await request(appPort, 'GET', `/api/convert?target=unknown&url=${encodeURIComponent(sub1)}`)
        assert.equal(invalidConvertTarget.status, 400)

        const missingConvertUrl = await request(appPort, 'GET', '/api/convert?target=clashmeta')
        assert.equal(missingConvertUrl.status, 400)

        const surgeVlessOnly = await request(appPort, 'GET', `/api/convert?target=surge&url=${encodeURIComponent(`http://127.0.0.1:${subPort}/vless-only`)}`)
        assert.equal(surgeVlessOnly.status, 422)

        const presets = await request(appPort, 'GET', '/api/rules/presets')
        assert.equal(presets.status, 200, presets.body)
        const presetList = JSON.parse(presets.body)
        assert.ok(presetList.some(preset => preset.id === 'personal'))
        for (const removed of ['basic', 'standard', 'developer', 'gaming', 'streaming']) {
            assert.ok(
                !presetList.some(preset => preset.id === removed),
                `the ${removed} preset must no longer be served`
            )
        }
        const personalPreset = presetList.find(preset => preset.id === 'personal')
        assert.ok(personalPreset, 'bundled personal preset should be listed')
        assert.equal(personalPreset.hasRuleProviders, true)
        assert.equal(personalPreset.groupCount, 22, 'bundled personal preset should expose 22 groups')
        assert.equal(personalPreset.ruleCount, 39, 'bundled personal preset should expose 39 rules')

        const exampleFile = JSON.parse(fs.readFileSync('rules.example.json', 'utf8'))
        assert.ok(exampleFile.presets['my-rules'].groups.length > 0, 'rules.example.json should stay valid')
        const exampleGroups = exampleFile.presets['my-rules'].groups
        assert.ok(
            !exampleGroups.some(group => group.name.includes('自动选择')),
            'rules.example.json should not define an Auto group'
        )
        for (const group of exampleGroups.filter(item => item.type === 'url-test')) {
            assert.equal(group.url, 'http://www.gstatic.com/generate_204')
            assert.equal(group.interval, 300)
            assert.equal(group.tolerance, 150)
        }

        // Custom presets mounted through DATA_DIR/rules.json load without a restart.
        const customPresetFile = path.join(dataDir, 'rules.json')
        fs.writeFileSync(customPresetFile, JSON.stringify({
            presets: {
                'my-rules': {
                    name: 'My Rules',
                    description: 'Custom preset for tests',
                    groups: [
                        { name: 'Proxy', type: 'select', proxies: ['Auto', 'DIRECT'], includeAll: true },
                        { name: 'Auto', type: 'url-test', url: 'http://www.gstatic.com/generate_204', interval: 300 },
                        { name: 'SS Only', type: 'url-test', filter: '(?i)^Mock-SS$', interval: 300 },
                        { name: 'Fallback Any', type: 'url-test', filter: 'ZZZ-NO-MATCH', interval: 300 }
                    ],
                    ruleProviders: {
                        custom: {
                            type: 'http',
                            behavior: 'classical',
                            format: 'text',
                            interval: 86400,
                            path: './ruleset/custom.list',
                            url: 'https://example.com/custom.list'
                        },
                        microsoft: {
                            type: 'http',
                            behavior: 'classical',
                            format: 'yaml',
                            interval: 86400,
                            path: './ruleset/custom-microsoft.yaml',
                            url: 'https://example.com/custom-microsoft.yaml'
                        }
                    },
                    rules: [
                        'RULE-SET,custom,Proxy',
                        'RULE-SET,microsoft,Proxy',
                        'DOMAIN-SUFFIX,example.com,SS Only',
                        'DOMAIN-SUFFIX,dropped.example,Missing Group',
                        'RULE-SET,missing,Proxy',
                        'MATCH,Proxy'
                    ]
                }
            }
        }))
        const customPresets = await request(appPort, 'GET', '/api/rules/presets')
        assert.equal(customPresets.status, 200, customPresets.body)
        const customPreset = JSON.parse(customPresets.body).find(preset => preset.id === 'my-rules')
        assert.ok(customPreset, 'custom preset from DATA_DIR/rules.json should be listed')
        assert.equal(customPreset.ruleCount, 4, 'rules with unknown groups or providers should be dropped')
        assert.equal(customPreset.groupCount, 4)

        const customConvert = await request(
            appPort,
            'GET',
            `/api/convert?target=mihomo&url=${encodeURIComponent(sub1)}&emoji=0&rulePreset=my-rules`
        )
        assert.equal(customConvert.status, 200, customConvert.body)
        const customConfig = yaml.load(customConvert.body.replace(/^#.*\n/gm, ''))
        const groupByName = new Map(customConfig['proxy-groups'].map(group => [group.name, group]))
        assert.deepEqual(groupByName.get('SS Only').proxies, ['Mock-SS'])
        assert.equal(groupByName.has('Fallback Any'), false, 'filter group with no matching node should be omitted')
        assert.deepEqual(
            groupByName.get('Proxy').proxies,
            ['Auto', 'DIRECT', 'Mock-SS', 'Mock-VMess', 'Mock-AnyTLS']
        )
        assert.equal(groupByName.get('SS Only').filter, undefined)
        assert.equal(groupByName.get('Proxy').includeAll, undefined)
        assert.deepEqual(customConfig['rule-providers'].custom, {
            type: 'http',
            behavior: 'classical',
            format: 'text',
            interval: 86400,
            path: './ruleset/custom.list',
            url: 'https://example.com/custom.list'
        })
        // A custom preset may reuse a personal-rules provider name for a
        // different file: only the personal-rules `.list` artefacts are
        // switched to the binary `.mrs`.
        assert.deepEqual(customConfig['rule-providers'].microsoft, {
            type: 'http',
            behavior: 'classical',
            format: 'yaml',
            interval: 86400,
            path: './ruleset/custom-microsoft.yaml',
            url: 'https://example.com/custom-microsoft.yaml'
        })
        assert.deepEqual(customConfig.rules, [
            'RULE-SET,custom,Proxy',
            'RULE-SET,microsoft,Proxy',
            'DOMAIN-SUFFIX,example.com,SS Only',
            'MATCH,Proxy'
        ])

        const personalConvert = await request(
            appPort,
            'GET',
            `/api/convert?target=mihomo&url=${encodeURIComponent(sub1)}&emoji=0&rulePreset=personal`
        )
        assert.equal(personalConvert.status, 200, personalConvert.body)
        const personalConfig = yaml.load(personalConvert.body.replace(/^#.*\n/gm, ''))
        // The mixed rule-sets are served from the split parts of personal-rules:
        // the domains as a binary domain set, the ranges as two ipcidr binaries
        // (resolved / never resolved) and everything else as classical text.
        // The classical `.list` provider is gone, so mihomo does not download
        // the big text file next to the small parts.
        assert.equal(personalConfig['rule-providers'].cn, undefined, 'the classical cn provider is replaced by its parts')
        assert.equal(personalConfig['rule-providers']['cn-cdn'], undefined, 'the classical cn-cdn provider is replaced by its parts')
        const cnParts = {
            'cn-domain': { behavior: 'domain', format: 'mrs', file: 'cn.domain.mrs' },
            'cn-ipcidr-nr': { behavior: 'ipcidr', format: 'mrs', file: 'cn.ipcidr-nr.mrs' },
            'cn-rest': { behavior: 'classical', format: 'text', file: 'cn.rest.list' }
        }
        for (const [name, expected] of Object.entries(cnParts)) {
            const provider = personalConfig['rule-providers'][name]
            assert.ok(provider, `personal preset should register ${name}`)
            assert.equal(provider.behavior, expected.behavior, `${name} behaviour`)
            assert.equal(provider.format, expected.format, `${name} format`)
            assert.match(provider.url, new RegExp(`/parts/${expected.file.replace(/\./g, '\\.')}$`), `${name} url`)
            assert.match(provider.path, new RegExp(`/${name}\\.(?:mrs|list)$`), `${name} path`)
        }
        // cnip has ranges in both flavours: the resolved ones and the ones
        // that must never trigger a DNS lookup.
        for (const [name, behavior] of [['cnip-ipcidr', 'ipcidr'], ['cnip-ipcidr-nr', 'ipcidr'], ['cnip-rest', 'classical']]) {
            const provider = personalConfig['rule-providers'][name]
            assert.ok(provider, `personal preset should register ${name}`)
            assert.equal(provider.behavior, behavior)
            assert.equal(provider.format, name === 'cnip-rest' ? 'text' : 'mrs')
        }
        // Every part of a split rule-set keeps the target of the original
        // rule, so the routing result does not change.
        const splitTargets = { ads: 'REJECT', cn: 'DIRECT', cnip: 'DIRECT', media: '🎥 Streaming' }
        const splitRules = personalConfig.rules.filter(rule => /^RULE-SET,(?:ads|cn|cnip|media)(?:-cdn)?-/.test(String(rule)))
        assert.equal(splitRules.length, 26, 'the four split rule-sets expand into 26 parts')
        for (const rule of splitRules) {
            const [type, name, target, params] = String(rule).split(',')
            assert.equal(type, 'RULE-SET')
            assert.ok(personalConfig['rule-providers'][name], `split rule must reference a registered provider: ${rule}`)
            const normalized = name.replace(/-cdn-/, '-')
            const base = normalized.replace(/-(?:domain|ipcidr-nr|ipcidr|rest)$/, '')
            assert.equal(target, splitTargets[base], `${rule} keeps the target of ${base}`)
            const part = normalized.slice(base.length + 1)
            if (part === 'ipcidr-nr') assert.equal(params, 'no-resolve', `${rule} must keep no-resolve`)
            else assert.equal(params, undefined, `${rule} must not carry no-resolve`)
        }
        assert.ok(personalConfig.rules.includes('RULE-SET,cn-ipcidr-nr,DIRECT,no-resolve'))
        assert.ok(personalConfig.rules.includes('RULE-SET,cn-domain,DIRECT'))
        // The ipcidr parts carry addresses only, so they cannot take part in
        // the domain based DNS policy.
        assert.ok(!Object.keys(personalConfig.dns['nameserver-policy']).some(key => key.includes('ipcidr')))
        // Small mixed rule-sets keep the classical text: splitting them would
        // add providers without saving bytes.
        for (const mixed of ['telegram', 'telegram-cdn']) {
            const provider = personalConfig['rule-providers'][mixed]
            assert.equal(provider.behavior, 'classical')
            assert.equal(provider.format, 'text')
            assert.match(provider.url, /\.list$/)
        }
        // DNS-only rule-sets: mirrored from personal-rules profile.yaml so the
        // fake-ip-filter and nameserver-policy layers can reference them.
        // They are pure-domain sets, so the mihomo family gets the binary
        // `.mrs` (smaller download, trie lookup on the DNS hot path).
        for (const dnsOnly of ['fakeip-filter', 'fakeip-filter-cdn', 'trackers', 'trackers-cdn']) {
            const provider = personalConfig['rule-providers'][dnsOnly]
            assert.ok(provider, `personal preset should register ${dnsOnly}`)
            assert.equal(provider.behavior, 'domain')
            assert.equal(provider.format, 'mrs')
            assert.match(provider.url, /\.mrs$/, `${dnsOnly} should point at the binary rule-set`)
            assert.match(provider.path, /\.mrs$/)
        }
        // networktest is pure-domain as well, so it uses the binary too.
        for (const binary of ['networktest', 'networktest-cdn', 'microsoft', 'microsoft-cdn']) {
            const provider = personalConfig['rule-providers'][binary]
            assert.ok(provider, `personal preset should register ${binary}`)
            assert.equal(provider.behavior, 'domain')
            assert.equal(provider.format, 'mrs')
            assert.match(provider.url, /\.mrs$/)
        }
        // A custom preset may reuse the same provider name for a different
        // file: only the personal-rules `.list` artefacts are switched.
        const customProviderPreset = {
            ...JSON.parse(JSON.stringify(personalConfig)),
            'rule-providers': {
                microsoft: {
                    type: 'http',
                    behavior: 'classical',
                    format: 'yaml',
                    interval: 86400,
                    path: './ruleset/custom-microsoft.yaml',
                    url: 'https://example.com/custom-microsoft.yaml'
                }
            }
        }
        assert.equal(customProviderPreset['rule-providers'].microsoft.format, 'yaml')
        assert.equal(personalConfig.sniffer.enable, true, 'mihomo + personal should emit sniffer')
        assert.deepEqual(personalConfig.dns['fake-ip-filter'], [
            'rule-set:fakeip-filter',
            'rule-set:trackers',
            '+.lan',
            '+.local',
            '+.in-addr.arpa'
        ])
        const personalPolicy = personalConfig.dns['nameserver-policy']
        assert.deepEqual(
            Object.keys(personalPolicy),
            ['+.lan', '+.local', '+.in-addr.arpa', ...directRuleSets.map(name => `rule-set:${name}`)],
            'nameserver-policy keys should mirror the personal preset DIRECT/REJECT rule-sets'
        )
        for (const [key, servers] of Object.entries(personalPolicy)) {
            assert.deepEqual(servers, domesticDns, `${key} should resolve through domestic DNS`)
        }
        assert.equal(personalPolicy['rule-set:ai'], undefined, 'proxied rule-sets must not use domestic DNS')
        assert.deepEqual(personalConfig.dns.nameserver, ['https://8.8.8.8/dns-query#RULES', 'https://1.1.1.1/dns-query#RULES'])
        for (const rule of personalConfig.rules) {
            const [type, name, policy] = rule.split(',')
            if (type !== 'RULE-SET' || !['DIRECT', 'REJECT'].includes(policy)) continue
            // The ipcidr parts hold addresses only, so they cannot take part in
            // a domain based DNS policy.
            if (personalConfig['rule-providers'][name].behavior === 'ipcidr') continue
            assert.ok(personalPolicy[`rule-set:${name}`], `RULE-SET,${name},${policy} should have a nameserver-policy entry`)
        }
        const personalGroupNames = personalConfig['proxy-groups'].map(group => group.name)
        for (const omitted of ['♻️ Auto', '🇭🇰 HongKong', '🏠 HomeBroadband', '💰 LowRate', '🇹🇼 Taiwan', '🇯🇵 Japan']) {
            assert.ok(
                !personalGroupNames.includes(omitted),
                `Mock-* nodes match no regional filter, so ${omitted} should be omitted`
            )
        }
        const selectGroup = personalConfig['proxy-groups'].find(group => group.name === '🚀 Select')
        assert.equal(selectGroup.type, 'select')
        assert.deepEqual(selectGroup.proxies, ['Mock-SS', 'Mock-VMess', 'Mock-AnyTLS'], 'Select expands every node')
        const aiGroup = personalConfig['proxy-groups'].find(group => group.name === '🤖 AI')
        assert.deepEqual(
            aiGroup.proxies,
            ['🚀 Proxies', '🚀 Select', '🌐 Other', 'DIRECT'],
            'business groups only list candidate groups, never nodes'
        )
        assert.ok(aiGroup.proxies.includes('🚀 Select'), 'business groups should offer the Select group')
        assert.ok(!aiGroup.proxies.includes('♻️ Auto'), 'business groups should not offer the removed Auto group')
        assert.equal(personalConfig.rules[personalConfig.rules.length - 1], 'MATCH,🚀 Proxies')
        const otherGroup = personalConfig['proxy-groups'].find(group => group.name === '🌐 Other')
        assert.equal(otherGroup.type, 'url-test')
        assert.deepEqual(otherGroup.proxies, ['Mock-SS', 'Mock-VMess', 'Mock-AnyTLS'])
        for (const group of personalConfig['proxy-groups']) {
            if (group.type !== 'url-test') {
                assert.equal(group.url, undefined, `${group.name} is a select group and must not set url`)
                assert.equal(group.tolerance, undefined, `${group.name} is a select group and must not set tolerance`)
                continue
            }
            assert.equal(group.url, 'http://www.gstatic.com/generate_204', `${group.name} health-check url`)
            assert.equal(group.interval, 300, `${group.name} health-check interval`)
            assert.equal(group.tolerance, 150, `${group.name} health-check tolerance`)
        }
        const proxiesGroup = personalConfig['proxy-groups'].find(group => group.name === '🚀 Proxies')
        assert.equal(proxiesGroup.type, 'select')
        assert.equal(proxiesGroup.proxies[0], '🚀 Select', 'Proxies starts with the Select group')
        assert.deepEqual(
            proxiesGroup.proxies,
            ['🚀 Select', '🌐 Other', 'DIRECT'],
            'Select and Other survive when no regional node matches'
        )
        assert.ok(!proxiesGroup.proxies.includes('Mock-SS'), 'Proxies lists groups only, never nodes')
        const proxyGroup = personalConfig['proxy-groups'].find(group => group.name === '🛰️ Proxy')
        assert.deepEqual(proxyGroup.proxies, ['🚀 Select', '🌐 Other', 'DIRECT'])
        assert.ok(!proxyGroup.proxies.includes('🚀 Proxies'), 'Proxy must not reference Proxies')
        const nonstandardGroup = personalConfig['proxy-groups'].find(group => group.name === '🔌 NonstandardPort')
        assert.equal(nonstandardGroup.type, 'select')
        assert.deepEqual(nonstandardGroup.proxies, ['DIRECT', '🚀 Proxies'])
        const dstPortRules = [
            'DST-PORT,1-79,🔌 NonstandardPort',
            'DST-PORT,81-442,🔌 NonstandardPort',
            'DST-PORT,444-65535,🔌 NonstandardPort'
        ]
        const matcherIndex = personalConfig.rules.indexOf('MATCH,🚀 Proxies')
        for (const rule of dstPortRules) {
            const ruleIndex = personalConfig.rules.indexOf(rule)
            assert.ok(ruleIndex >= 0, `personal preset should emit ${rule}`)
            assert.ok(ruleIndex < matcherIndex, `${rule} must come before MATCH`)
        }
        const gameGroup = personalConfig['proxy-groups'].find(group => group.name === '🎮 Game')
        assert.equal(gameGroup.proxies[0], 'DIRECT', 'Game defaults to DIRECT')
        assert.deepEqual(gameGroup.proxies, ['DIRECT', '🚀 Proxies', '🚀 Select', '🌐 Other'])
        assert.ok(
            personalGroupNames.every(name => /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})/u.test(name)),
            'every personal group should start with an emoji or flag'
        )
        assert.ok(!personalGroupNames.includes('🖐️ Manual'), 'Manual group was removed')
        assert.ok(!personalGroupNames.includes('🐟 Final'), 'Final was renamed to Proxies')
        for (const rule of personalConfig.rules) {
            const tokens = rule.split(',').map(token => token.trim())
            // A RULE-SET may carry a trailing `no-resolve` parameter; the
            // policy is the token in front of it.
            const policy = tokens[tokens.length - 1] === 'no-resolve' ? tokens[tokens.length - 2] : tokens[tokens.length - 1]
            if (rule.startsWith('AND,')) continue
            assert.ok(
                ['DIRECT', 'REJECT'].includes(policy) || personalGroupNames.includes(policy),
                `rule policy should reference an existing emoji group: ${rule}`
            )
        }

        // Shadowrocket: rulePreset switches output from Base64 to a CONF profile.
        const shadowrocketPreset = await request(
            appPort,
            'GET',
            `/api/convert?target=shadowrocket&url=${encodeURIComponent(sub1)}&emoji=0&rulePreset=personal`
        )
        assert.equal(shadowrocketPreset.status, 200, shadowrocketPreset.body)
        assert.match(shadowrocketPreset.headers['content-type'], /text\/plain/)
        assert.match(shadowrocketPreset.headers['content-disposition'], /filename="config\.conf"/)
        assert.match(shadowrocketPreset.body, /^\[General\]$/m)
        assert.match(shadowrocketPreset.body, /^\[Proxy\]$/m)
        assert.match(shadowrocketPreset.body, /^\[Proxy Group\]$/m, 'the personal preset keeps the groups that can still switch')
        assert.match(shadowrocketPreset.body, /^\[Rule\]$/m)
        assert.match(shadowrocketPreset.body, /^dns-server = https:\/\/doh\.pub\/dns-query,https:\/\/dns\.alidns\.com\/dns-query,223\.5\.5\.5,119\.29\.29\.29$/m)
        assert.match(shadowrocketPreset.body, /^fallback-dns-server = https:\/\/1\.1\.1\.1\/dns-query#proxy$/m)
        assert.match(shadowrocketPreset.body, /^tun-excluded-routes = .*192\.168\.0\.0\/16.*$/m)
        assert.match(shadowrocketPreset.body, /^ipv6 = false$/m)
        assert.match(shadowrocketPreset.body, /^prefer-ipv6 = false$/m)
        assert.match(shadowrocketPreset.body, /^dns-direct-system = false$/m)
        assert.match(shadowrocketPreset.body, /^dns-direct-fallback-proxy = true$/m)
        assert.match(shadowrocketPreset.body, /^private-ip-answer = true$/m)
        assert.doesNotMatch(shadowrocketPreset.body, /^(?:direct|proxy)-dns-server =/m)
        assert.match(shadowrocketPreset.body, new RegExp(`^Mock-SS = ss,127\\.0\\.0\\.1,${onlineA.port},password=password,method=aes-256-gcm$`, 'm'))
        assert.match(shadowrocketPreset.body, /^Mock-AnyTLS = anytls,127\.0\.0\.1,/m)
        assert.match(shadowrocketPreset.body, /^FINAL,PROXY$/m)
        assert.doesNotMatch(shadowrocketPreset.body, /MATCH,/, 'Shadowrocket rules use FINAL instead of MATCH')
        assert.doesNotMatch(shadowrocketPreset.body, /\bundefined\b/)
        assert.match(shadowrocketPreset.body, /^\[URL Rewrite\]$/m)
        assert.match(shadowrocketPreset.body, /^\^https\?:\/\/\(www\.\)\?g\.cn https:\/\/www\.google\.com 302$/m)
        assert.match(shadowrocketPreset.body, /^\^https\?:\/\/\(www\.\)\?google\.cn https:\/\/www\.google\.com 302$/m)

        // A removed preset id (a bookmarked link) falls back to the personal
        // preset and says so instead of silently answering with other rules.
        const shadowrocketRemovedPreset = await request(
            appPort,
            'GET',
            `/api/convert?target=shadowrocket&url=${encodeURIComponent(sub1)}&emoji=0&rulePreset=standard`
        )
        assert.equal(shadowrocketRemovedPreset.status, 200, shadowrocketRemovedPreset.body)
        assert.match(
            shadowrocketRemovedPreset.body,
            /^# unknown rule preset "standard", using "personal"$/m,
            'an unknown preset must be reported'
        )

        const shadowrocketDefault = await request(appPort, 'GET', `/api/convert?target=shadowrocket&url=${encodeURIComponent(sub1)}&emoji=0`)
        assert.equal(shadowrocketDefault.status, 200, shadowrocketDefault.body)
        assert.match(shadowrocketDefault.headers['content-disposition'], /filename="config\.txt"/)
        const decodedShadowrocket = Buffer.from(shadowrocketDefault.body, 'base64').toString('utf8')
        assert.ok(
            decodedShadowrocket.split('\n').every(line => line.includes('://')),
            'Shadowrocket without rulePreset stays Base64 share links'
        )

        const shadowrocketPersonal = await request(
            appPort,
            'GET',
            `/api/convert?target=shadowrocket&url=${encodeURIComponent(sub1)}&emoji=0&rulePreset=personal`
        )
        assert.equal(shadowrocketPersonal.status, 200, shadowrocketPersonal.body)
        assert.doesNotMatch(shadowrocketPersonal.body, /^🚀 Select = /m, 'the unreferenced all-node Select group is not emitted')
        assert.doesNotMatch(shadowrocketPersonal.body, /^🌐 Other = /m, 'the unreferenced url-test Other group is not emitted')
        assert.doesNotMatch(shadowrocketPersonal.body, /^.*= url-test,/m, 'unreferenced url-test groups are not emitted')
        // Groups that only proxy (or only reject/direct) end up with a single
        // builtin candidate: they are dropped and their rules use PROXY /
        // DIRECT / REJECT directly, leaving only the groups that can switch.
        for (const groupName of ['🚀 Proxies', '🛰️ Proxy', '🤖 AI', '📲 Telegram', '🎥 Streaming', '💬 Social', '💳 Payment', '🔍 Google']) {
            assert.doesNotMatch(
                shadowrocketPersonal.body,
                new RegExp(`^${groupName} = `, 'm'),
                `${groupName} collapses into PROXY and is not emitted`
            )
        }
        assert.match(shadowrocketPersonal.body, /^🪟 Microsoft = select,DIRECT,PROXY$/m)
        assert.match(shadowrocketPersonal.body, /^🍎 Apple = select,DIRECT,PROXY$/m)
        assert.match(shadowrocketPersonal.body, /^🎮 Game = select,DIRECT,PROXY$/m)
        assert.match(shadowrocketPersonal.body, /^🔌 NonstandardPort = select,DIRECT,PROXY$/m)
        assert.match(shadowrocketPersonal.body, /^DOMAIN,self\.events\.data\.microsoft\.com,DIRECT$/m)
        assert.match(shadowrocketPersonal.body, /^RULE-SET,https:\/\/cdn\.jsdelivr\.net\/gh\/Njryadmin\/personal-rules@main\/dist\/rules\/ai\.list,PROXY$/m)
        assert.match(shadowrocketPersonal.body, /^RULE-SET,https:\/\/cdn\.jsdelivr\.net\/gh\/Njryadmin\/personal-rules@main\/dist\/rules\/games\.list,🎮 Game$/m)
        assert.doesNotMatch(shadowrocketPersonal.body, /raw\.githubusercontent\.com/, 'raw GitHub rule-set URLs are replaced by their jsDelivr mirror')
        assert.match(shadowrocketPersonal.body, /^AND,\(\(PROTOCOL,UDP\),\(DST-PORT,443\)\),REJECT$/m)
        assert.match(shadowrocketPersonal.body, /^FINAL,PROXY$/m)
        assert.ok(
            shadowrocketPersonal.body.indexOf('DOMAIN,self.events.data.microsoft.com,DIRECT') <
            shadowrocketPersonal.body.indexOf('dist/rules/ai.list,PROXY'),
            'the Microsoft telemetry domain must be DIRECT before the AI rule-set'
        )
        assert.doesNotMatch(shadowrocketPersonal.body, /^RULE-SET,(?!https?:)/m, 'RULE-SET rules should reference provider URLs')

        const shadowrocketCustom = await request(
            appPort,
            'GET',
            `/api/convert?target=shadowrocket&url=${encodeURIComponent(sub1)}&emoji=0&rulePreset=my-rules`
        )
        assert.equal(shadowrocketCustom.status, 200, shadowrocketCustom.body)
        const customShadowrocketGroups = shadowrocketCustom.body.split('[Proxy Group]\n')[1].split('\n\n[Rule]')[0].split('\n')
        assert.deepEqual(customShadowrocketGroups, [
            'SS Only = url-test,Mock-SS,url=http://www.gstatic.com/generate_204,interval=300,tolerance=150'
        ])
        const customShadowrocketRules = shadowrocketCustom.body.split('[Rule]\n')[1].split('\n\n[URL Rewrite]')[0].split('\n')
        assert.deepEqual(customShadowrocketRules, [
            'RULE-SET,https://example.com/custom.list,PROXY',
            'RULE-SET,https://example.com/custom-microsoft.yaml,PROXY',
            'DOMAIN-SUFFIX,example.com,SS Only',
            'FINAL,PROXY'
        ])

        // A malformed custom file must never break preset listing or conversion.
        await new Promise(resolve => setTimeout(resolve, 25))
        fs.writeFileSync(customPresetFile, '{ not valid json')
        const brokenPresets = await request(appPort, 'GET', '/api/rules/presets')
        assert.equal(brokenPresets.status, 200, brokenPresets.body)
        const brokenList = JSON.parse(brokenPresets.body)
        assert.ok(brokenList.some(preset => preset.id === 'personal'))
        assert.ok(brokenList.every(preset => preset.id !== 'my-rules'))
        const brokenFallback = await request(
            appPort,
            'GET',
            `/api/convert?target=mihomo&url=${encodeURIComponent(sub1)}&rulePreset=my-rules`
        )
        assert.equal(brokenFallback.status, 200, brokenFallback.body)
        assert.match(brokenFallback.body, /GEOIP,CN,DIRECT/)
        assert.doesNotMatch(brokenFallback.body, /RULE-SET,custom/)

        const targets = await request(appPort, 'GET', '/api/targets')
        assert.equal(targets.status, 200)
        const targetList = JSON.parse(targets.body)
        assert.ok(targetList.some(target =>
            target.id === 'singbox' &&
            target.extension === 'json' &&
            target.nodeTypes.includes('anytls')
        ))
        assert.ok(targetList.some(target => target.id === 'shadowrocket' && target.rulePresets === true), 'shadowrocket should advertise rule-preset support')

        for (const target of targetList) {
            const converted = await request(
                appPort,
                'GET',
                `/api/convert?target=${target.id}&url=${encodeURIComponent(sub1)}&emoji=0`
            )
            assert.equal(converted.status, 200, `${target.id}: ${converted.body}`)
            assert.match(converted.headers['content-type'], new RegExp(target.contentType.split(';')[0]))
            assert.ok(converted.body.trim(), `${target.id} should return output`)
        }

        // Base64 share links and sing-box JSON cannot carry `#` comments, so
        // the report travels in a response header instead.
        const v2rayuConvert = await request(appPort, 'GET', `/api/convert?target=v2rayu&url=${encodeURIComponent(sub1)}&emoji=0`)
        assert.equal(v2rayuConvert.status, 200, v2rayuConvert.body)
        assert.ok(v2rayuConvert.headers['x-laowang-report'], 'a base64 target must report through the X-Laowang-Report header')
        const v2rayuReport = JSON.parse(decodeURIComponent(v2rayuConvert.headers['x-laowang-report']))
        assert.ok(
            Object.keys(v2rayuReport.skipped).some(reason => reason.includes('ANYTLS')),
            'the report must list the protocols v2rayu cannot import'
        )
        const singBoxConvert = await request(appPort, 'GET', `/api/convert?target=singbox&url=${encodeURIComponent(sub1)}&emoji=0`)
        assert.equal(singBoxConvert.status, 200, singBoxConvert.body)
        assert.ok(singBoxConvert.headers['x-laowang-report'], 'a sing-box target must report through the X-Laowang-Report header')
        const singBoxConfig = JSON.parse(singBoxConvert.body)
        assert.equal(singBoxConfig.route.rule_set.length, 16, 'the personal preset becomes 16 sing-box rule-sets')
        assert.ok(
            singBoxConfig.route.rules.every(rule => typeof rule.outbound === 'string'),
            'every sing-box rule carries an outbound'
        )

        const encodedSource = `http://127.0.0.1:${subPort}/encoded?token=a%26b`
        const encodedConversion = await request(
            appPort,
            'GET',
            `/api/convert?target=clashmeta&url=${encodeURIComponent(encodedSource)}&emoji=0`
        )
        assert.equal(encodedConversion.status, 200, encodedConversion.body)
        assert.equal(lastEncodedRequest, '/encoded?token=a%26b', 'subscription URL must not be decoded twice')

        const mergePreview = await request(appPort, 'POST', '/api/merge/preview', { urls: [sub1, sub2], dedupe: false })
        assert.equal(mergePreview.status, 200, mergePreview.body)
        assert.equal(JSON.parse(mergePreview.body).total, 5)

        const merge = await request(appPort, 'POST', '/api/merge', {
            urls: [sub1, sub2],
            target: 'singbox',
            dedupe: true,
            emoji: false
        })
        assert.equal(merge.status, 200, merge.body)
        const mergeJson = JSON.parse(merge.body)
        assert.ok(mergeJson.outbounds.some(outbound => outbound.type === 'anytls'))
        assert.ok(Array.isArray(mergeJson.route.rule_set), 'the sing-box merge carries the personal rule-sets')
        const mergeJsonReport = await request(appPort, 'POST', '/api/merge?format=json', {
            urls: [sub1],
            target: 'v2rayu',
            dedupe: true,
            emoji: false
        })
        assert.equal(mergeJsonReport.status, 200, mergeJsonReport.body)
        const mergeSummary = JSON.parse(mergeJsonReport.body)
        assert.ok(mergeSummary.report, 'the merge response carries the conversion report')
        assert.ok(
            Object.keys(mergeSummary.report.skipped).some(reason => reason.includes('ANYTLS')),
            'the merge report lists the protocols v2rayu cannot import'
        )

        const shadowrocketMerge = await request(appPort, 'POST', '/api/merge', {
            urls: [sub1],
            target: 'shadowrocket',
            dedupe: true,
            emoji: false,
            rulePreset: 'personal'
        })
        assert.equal(shadowrocketMerge.status, 200, shadowrocketMerge.body)
        assert.match(shadowrocketMerge.headers['content-disposition'], /filename="merged-shadowrocket\.conf"/)
        assert.match(shadowrocketMerge.body, /^\[Proxy\]$/m)
        assert.match(shadowrocketMerge.body, /^FINAL,PROXY$/m)

        const healthCheck = await request(appPort, 'POST', '/api/health/check', {
            url: health,
            exportTarget: 'clashmeta',
            timeout: 800,
            concurrent: 2
        })
        assert.equal(healthCheck.status, 200, healthCheck.body)
        const healthJson = JSON.parse(healthCheck.body)
        assert.equal(healthJson.summary.online, 1)
        assert.equal(healthJson.summary.offline, 1)
        assert.match(healthJson.exportConfig, /Mock-SS/)
        assert.doesNotMatch(healthJson.exportConfig, /Mock-Offline/)

        const shadowrocketHealth = await request(appPort, 'POST', '/api/health/check', {
            url: health,
            exportTarget: 'shadowrocket',
            timeout: 800,
            concurrent: 2
        })
        assert.equal(shadowrocketHealth.status, 200, shadowrocketHealth.body)
        const shadowrocketHealthJson = JSON.parse(shadowrocketHealth.body)
        assert.equal(shadowrocketHealthJson.exportFileName, 'online-nodes.conf')
        assert.match(shadowrocketHealthJson.exportConfig, /^\[Proxy\]$/m)
        assert.match(shadowrocketHealthJson.exportConfig, /^FINAL,PROXY$/m)
        assert.doesNotMatch(shadowrocketHealthJson.exportConfig, /Mock-Offline/)

        const ping = await request(appPort, 'GET', `/api/health/ping?server=127.0.0.1&port=${onlineA.port}&timeout=800`)
        assert.equal(ping.status, 200, ping.body)
        assert.equal(JSON.parse(ping.body).success, true)

        const invalidPing = await request(appPort, 'GET', '/api/health/ping?server=example.com&port=70000')
        assert.equal(invalidPing.status, 400)

        const invalidHealthTarget = await request(appPort, 'POST', '/api/health/check', {
            nodes: [{ server: 'example.com', port: 443 }],
            exportTarget: 'unknown'
        })
        assert.equal(invalidHealthTarget.status, 400)

        const initialLinks = await request(appPort, 'GET', '/api/shortlink/list')
        assert.equal(initialLinks.status, 200, initialLinks.body)
        assert.deepEqual(JSON.parse(initialLinks.body).links, [])

        const createdLink = await request(appPort, 'POST', '/api/shortlink', {
            url: clashUrl(appPort, sub1),
            code: 'test-profile'
        }, {
            Host: 'sub.example.com',
            'X-Forwarded-Proto': 'https'
        })
        assert.equal(createdLink.status, 201, createdLink.body)
        const createdJson = JSON.parse(createdLink.body)
        assert.equal(createdJson.shortUrl, 'https://sub.example.com/s/test-profile')

        const duplicateCode = await request(appPort, 'POST', '/api/shortlink', {
            url: clashUrl(appPort, sub2),
            code: 'test-profile'
        })
        assert.equal(duplicateCode.status, 409)

        const invalidCode = await request(appPort, 'POST', '/api/shortlink', {
            url: clashUrl(appPort, sub2),
            code: 'x'
        })
        assert.equal(invalidCode.status, 400)

        const listedLinks = await request(appPort, 'GET', '/api/shortlink/list', null, {
            Host: 'sub.example.com',
            'X-Forwarded-Proto': 'https'
        })
        assert.equal(JSON.parse(listedLinks.body).links.length, 1)

        const redirect = await request(appPort, 'GET', '/s/test-profile')
        assert.equal(redirect.status, 302)
        assert.equal(redirect.headers.location, clashUrl(appPort, sub1))

        const stats = await request(appPort, 'GET', '/api/shortlink/test-profile/stats')
        assert.equal(JSON.parse(stats.body).clicks, 1)

        const removed = await request(appPort, 'DELETE', '/api/shortlink/test-profile')
        assert.equal(removed.status, 200, removed.body)
        assert.ok(fs.existsSync(path.join(dataDir, 'shortlinks.json')))

        const missingStats = await request(appPort, 'GET', '/api/shortlink/test-profile/stats')
        assert.equal(missingStats.status, 404)

        const invalidShortLink = await request(appPort, 'POST', '/api/shortlink', {
            url: 'javascript:alert(1)'
        })
        assert.equal(invalidShortLink.status, 400)

        const missingApi = await request(appPort, 'GET', '/api/not-a-route')
        assert.equal(missingApi.status, 404)
        assert.match(missingApi.headers['content-type'], /application\/json/)

        for (const route of ['/', '/converter', '/shortlink', '/about', '/health', '/merge']) {
            const page = await request(appPort, 'GET', route, null, { Accept: 'text/html' })
            assert.equal(page.status, 200, `${route}: ${page.body}`)
            assert.match(page.headers['content-type'], /text\/html/)
            assert.match(page.body, /<div id="app"><\/div>/)
        }

        console.log('api tests passed')
    } finally {
        appProcess.kill()
        subServer.close()
        onlineA.server.close()
        onlineB.server.close()
        fs.rmSync(dataDir, { recursive: true, force: true })
        if (stderr) process.stderr.write(stderr)
    }
}

function clashUrl(appPort, subscriptionUrl) {
    return `http://127.0.0.1:${appPort}/api/convert?target=clashmeta&url=${encodeURIComponent(subscriptionUrl)}`
}

main().catch(error => {
    console.error(error)
    process.exit(1)
})
