import { Buffer } from 'buffer'
import yaml from 'js-yaml'

function decodeBase64(input) {
    const normalized = String(input || '')
        .trim()
        .replace(/-/g, '+')
        .replace(/_/g, '/')
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
    return Buffer.from(padded, 'base64').toString('utf8')
}

function encodeBase64Url(input) {
    return Buffer.from(String(input)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function safeDecode(value = '') {
    try {
        return decodeURIComponent(value)
    } catch {
        return value
    }
}

function parsePort(value, fallback) {
    const port = Number.parseInt(value, 10)
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : fallback
}

function splitLines(content) {
    return String(content || '')
        .replace(/\r/g, '')
        .split('\n')
        .map(line => line.trim())
        .filter(line => line && !line.startsWith('#'))
}

export function parseSubscription(content) {
    let body = String(content || '').trim()

    try {
        const decoded = decodeBase64(body)
        if (decoded.includes('://')) body = decoded
    } catch {
        // Plain subscriptions are expected too.
    }

    const structuredNodes = parseStructuredSubscription(body).filter(isValidNode)
    if (structuredNodes.length) return structuredNodes

    const nodes = []
    for (const line of splitLines(body)) {
        const parser = line.startsWith('ss://') ? parseSS
            : line.startsWith('ssr://') ? parseSSR
                : line.startsWith('vmess://') ? parseVmess
                    : line.startsWith('vless://') ? parseVless
                        : line.startsWith('trojan://') ? parseTrojan
                            : line.startsWith('hysteria://') ? parseHysteria
                                : (line.startsWith('hysteria2://') || line.startsWith('hy2://')) ? parseHysteria2
                                    : line.startsWith('tuic://') ? parseTuic
                                        : line.startsWith('snell://') ? parseSnell
                                            : (line.startsWith('socks://') || line.startsWith('socks5://')) ? parseSocks
                                                : line.startsWith('anytls://') ? parseAnyTLS
                                                    : (line.startsWith('http://') || line.startsWith('https://')) ? parseHttpProxy
                                        : null

        if (!parser) continue
        const node = parser(line)
        if (isValidNode(node)) nodes.push(node)
    }

    return nodes
}

function parseStructuredSubscription(body) {
    const trimmed = String(body || '').trim()
    if (!trimmed) return []

    if (trimmed.startsWith('{')) {
        try {
            const config = JSON.parse(trimmed)
            if (Array.isArray(config.outbounds)) {
                return config.outbounds.map(fromSingBoxOutbound).filter(Boolean)
            }
        } catch {
            return []
        }
    }

    if (!trimmed.includes('proxies:')) return []

    try {
        const config = yaml.load(trimmed)
        if (!config || !Array.isArray(config.proxies)) return []
        return config.proxies.map(fromClashProxy).filter(Boolean)
    } catch {
        return []
    }
}

function fromClashProxy(proxy) {
    if (!proxy || typeof proxy !== 'object') return null
    const base = {
        type: proxy.type,
        name: proxy.name || `${proxy.type || 'Proxy'} Node`,
        server: proxy.server,
        port: parsePort(proxy.port)
    }
    if (!base.server || !base.port) return null

    switch (proxy.type) {
        case 'ss':
            return {
                ...base,
                method: proxy.cipher,
                password: proxy.password,
                plugin: proxy.plugin === 'obfs' ? 'obfs-local' : proxy.plugin,
                pluginOpts: proxy['plugin-opts']
            }
        case 'ssr':
            return {
                ...base,
                method: proxy.cipher,
                password: proxy.password,
                protocol: proxy.protocol,
                protocolParam: proxy['protocol-param'] || '',
                obfs: proxy.obfs,
                obfsParam: proxy['obfs-param'] || ''
            }
        case 'vmess':
            return withClashTransport({
                ...base,
                uuid: proxy.uuid,
                alterId: proxy.alterId || proxy['alter-id'] || 0,
                cipher: proxy.cipher || 'auto',
                network: proxy.network || 'tcp',
                tls: proxy.tls === true,
                sni: proxy.servername || proxy.sni || proxy.server
            }, proxy)
        case 'vless':
            return withClashTransport({
                ...base,
                uuid: proxy.uuid,
                flow: proxy.flow || '',
                network: proxy.network || 'tcp',
                tls: proxy.tls === true || Boolean(proxy['reality-opts']),
                security: proxy['reality-opts'] ? 'reality' : (proxy.tls ? 'tls' : ''),
                sni: proxy.servername || proxy.sni || proxy.server,
                reality: proxy['reality-opts'] ? {
                    publicKey: proxy['reality-opts']['public-key'] || '',
                    shortId: proxy['reality-opts']['short-id'] || '',
                    fingerprint: proxy['client-fingerprint'] || 'chrome',
                    sni: proxy.servername || proxy.sni || proxy.server
                } : null
            }, proxy)
        case 'trojan':
            return withClashTransport({
                ...base,
                password: proxy.password,
                network: proxy.network || 'tcp',
                sni: proxy.sni || proxy.servername || proxy.server,
                alpn: proxy.alpn || []
            }, proxy)
        case 'hysteria':
            return {
                ...base,
                auth: proxy.auth_str || proxy['auth-str'] || proxy.auth || '',
                up: parsePort(proxy.up || proxy['up-speed'], 100),
                down: parsePort(proxy.down || proxy['down-speed'], 100),
                alpn: Array.isArray(proxy.alpn) ? proxy.alpn[0] : (proxy.alpn || 'h3'),
                obfs: proxy.obfs || '',
                sni: proxy.sni || proxy.server,
                insecure: proxy['skip-cert-verify'] === true
            }
        case 'hysteria2':
            return {
                ...base,
                password: proxy.password || proxy.auth || '',
                obfs: proxy.obfs || '',
                obfsPassword: proxy['obfs-password'] || '',
                sni: proxy.sni || proxy.server,
                insecure: proxy['skip-cert-verify'] === true
            }
        case 'tuic':
            return {
                ...base,
                uuid: proxy.uuid,
                password: proxy.password,
                token: proxy.token || '',
                congestion: proxy['congestion-controller'] || proxy.congestion_control || 'bbr',
                alpn: proxy.alpn || ['h3'],
                sni: proxy.sni || proxy.server,
                insecure: proxy['skip-cert-verify'] === true,
                udpRelayMode: proxy['udp-relay-mode'] || 'native'
            }
        case 'anytls':
            return {
                ...base,
                password: proxy.password || '',
                sni: proxy.sni || proxy.servername || proxy.server,
                alpn: Array.isArray(proxy.alpn) ? proxy.alpn : (proxy.alpn ? [proxy.alpn] : []),
                insecure: proxy['skip-cert-verify'] === true,
                fingerprint: proxy['client-fingerprint'] || proxy.fingerprint || 'chrome',
                idleSessionCheckInterval: proxy['idle-session-check-interval'] || proxy.idleSessionCheckInterval || '',
                idleSessionTimeout: proxy['idle-session-timeout'] || proxy.idleSessionTimeout || '',
                minIdleSession: proxy['min-idle-session'] ?? proxy.minIdleSession
            }
        case 'snell':
            return {
                ...base,
                psk: proxy.psk || proxy.password || '',
                version: parsePort(proxy.version, 3),
                obfs: proxy.obfs || proxy['obfs-opts']?.mode || '',
                obfsHost: proxy['obfs-opts']?.host || ''
            }
        case 'http':
            return {
                ...base,
                username: proxy.username || '',
                password: proxy.password || '',
                tls: proxy.tls === true,
                sni: proxy.sni || proxy.servername || proxy.server
            }
        case 'socks5':
        case 'socks':
            return {
                ...base,
                type: 'socks5',
                username: proxy.username || '',
                password: proxy.password || '',
                tls: proxy.tls === true
            }
        default:
            return null
    }
}

function withClashTransport(node, proxy) {
    if (node.network === 'ws' && proxy['ws-opts']) {
        node.ws = {
            path: proxy['ws-opts'].path || '/',
            headers: proxy['ws-opts'].headers || {}
        }
    }
    if (node.network === 'grpc' && proxy['grpc-opts']) {
        node.grpc = {
            serviceName: proxy['grpc-opts']['grpc-service-name'] || ''
        }
    }
    return node
}

function fromSingBoxOutbound(outbound) {
    if (!outbound || typeof outbound !== 'object' || !outbound.server || !outbound.server_port) return null
    const typeMap = {
        shadowsocks: 'ss',
        shadowsocksr: 'ssr',
        socks: 'socks5'
    }
    const type = typeMap[outbound.type] || outbound.type
    const base = {
        type,
        name: outbound.tag || `${type} Node`,
        server: outbound.server,
        port: parsePort(outbound.server_port)
    }

    switch (type) {
        case 'ss':
            return {
                ...base,
                method: outbound.method,
                password: outbound.password,
                plugin: outbound.plugin || '',
                pluginOpts: outbound.plugin_opts || ''
            }
        case 'ssr':
            return {
                ...base,
                method: outbound.method,
                password: outbound.password,
                protocol: outbound.protocol,
                protocolParam: outbound.protocol_param || '',
                obfs: outbound.obfs,
                obfsParam: outbound.obfs_param || ''
            }
        case 'vmess':
            return withSingBoxTransport({
                ...base,
                uuid: outbound.uuid,
                alterId: outbound.alter_id || 0,
                cipher: outbound.security || 'auto',
                network: outbound.transport?.type || 'tcp',
                tls: outbound.tls?.enabled === true,
                sni: outbound.tls?.server_name || outbound.server
            }, outbound)
        case 'vless':
            return withSingBoxTransport({
                ...base,
                uuid: outbound.uuid,
                flow: outbound.flow || '',
                network: outbound.transport?.type || 'tcp',
                tls: outbound.tls?.enabled === true,
                security: outbound.tls?.reality?.enabled ? 'reality' : (outbound.tls?.enabled ? 'tls' : ''),
                sni: outbound.tls?.server_name || outbound.server,
                reality: outbound.tls?.reality?.enabled ? {
                    publicKey: outbound.tls.reality.public_key || '',
                    shortId: outbound.tls.reality.short_id || '',
                    fingerprint: 'chrome',
                    sni: outbound.tls.server_name || outbound.server
                } : null
            }, outbound)
        case 'trojan':
            return withSingBoxTransport({
                ...base,
                password: outbound.password,
                network: outbound.transport?.type || 'tcp',
                sni: outbound.tls?.server_name || outbound.server,
                alpn: outbound.tls?.alpn || []
            }, outbound)
        case 'hysteria':
            return {
                ...base,
                auth: outbound.auth_str || outbound.auth || '',
                up: parsePort(outbound.up_mbps, 100),
                down: parsePort(outbound.down_mbps, 100),
                alpn: outbound.tls?.alpn?.[0] || 'h3',
                obfs: outbound.obfs || '',
                sni: outbound.tls?.server_name || outbound.server,
                insecure: outbound.tls?.insecure === true
            }
        case 'hysteria2':
            return {
                ...base,
                password: outbound.password || '',
                obfs: outbound.obfs?.type || '',
                obfsPassword: outbound.obfs?.password || '',
                sni: outbound.tls?.server_name || outbound.server,
                insecure: outbound.tls?.insecure === true
            }
        case 'tuic':
            return {
                ...base,
                uuid: outbound.uuid,
                password: outbound.password,
                token: outbound.token || '',
                congestion: outbound.congestion_control || 'bbr',
                alpn: outbound.tls?.alpn || ['h3'],
                sni: outbound.tls?.server_name || outbound.server,
                insecure: outbound.tls?.insecure === true,
                udpRelayMode: outbound.udp_relay_mode || 'native'
            }
        case 'anytls':
            return {
                ...base,
                password: outbound.password || '',
                sni: outbound.tls?.server_name || outbound.server,
                alpn: outbound.tls?.alpn || [],
                insecure: outbound.tls?.insecure === true,
                fingerprint: outbound.tls?.utls?.fingerprint || 'chrome',
                idleSessionCheckInterval: outbound.idle_session_check_interval || '',
                idleSessionTimeout: outbound.idle_session_timeout || '',
                minIdleSession: outbound.min_idle_session
            }
        case 'http':
            return {
                ...base,
                username: outbound.username || '',
                password: outbound.password || '',
                tls: outbound.tls?.enabled === true,
                sni: outbound.tls?.server_name || outbound.server
            }
        case 'socks5':
            return {
                ...base,
                username: outbound.username || '',
                password: outbound.password || ''
            }
        default:
            return null
    }
}

function withSingBoxTransport(node, outbound) {
    if (node.network === 'ws') {
        node.ws = {
            path: outbound.transport?.path || '/',
            headers: outbound.transport?.headers || {}
        }
    }
    if (node.network === 'grpc') {
        node.grpc = {
            serviceName: outbound.transport?.service_name || ''
        }
    }
    return node
}

function parseSS(uri) {
    try {
        const hashIndex = uri.indexOf('#')
        const name = hashIndex >= 0 ? safeDecode(uri.slice(hashIndex + 1)) : 'SS Node'
        const rawWithQuery = hashIndex >= 0 ? uri.slice(5, hashIndex) : uri.slice(5)
        const queryIndex = rawWithQuery.indexOf('?')
        const raw = (queryIndex >= 0 ? rawWithQuery.slice(0, queryIndex) : rawWithQuery).replace(/\/$/, '')
        const params = new URLSearchParams(queryIndex >= 0 ? rawWithQuery.slice(queryIndex + 1) : '')
        const plugin = parsePlugin(params.get('plugin'))

        if (raw.includes('@')) {
            const atIndex = raw.lastIndexOf('@')
            const authPart = raw.slice(0, atIndex)
            const serverPart = raw.slice(atIndex + 1)
            const auth = authPart.includes(':') ? safeDecode(authPart) : decodeBase64(safeDecode(authPart))
            const split = auth.indexOf(':')
            const [server, port] = splitHostPort(serverPart)

            if (split > 0 && server && port) {
                return {
                    type: 'ss',
                    name,
                    server,
                    port,
                    method: auth.slice(0, split),
                    password: auth.slice(split + 1),
                    ...plugin
                }
            }
        }

        const decoded = decodeBase64(raw)
        const atIndex = decoded.lastIndexOf('@')
        if (atIndex < 0) return null

        const auth = decoded.slice(0, atIndex)
        const target = decoded.slice(atIndex + 1)
        const split = auth.indexOf(':')
        const [server, port] = splitHostPort(target)
        if (split < 1 || !server || !port) return null

        return {
            type: 'ss',
            name,
            server,
            port,
            method: auth.slice(0, split),
            password: auth.slice(split + 1),
            ...plugin
        }
    } catch {
        return null
    }
}

function splitHostPort(value) {
    const raw = safeDecode(value)
    if (raw.startsWith('[')) {
        const end = raw.indexOf(']')
        return [raw.slice(1, end), parsePort(raw.slice(end + 2))]
    }
    const index = raw.lastIndexOf(':')
    return index > 0 ? [raw.slice(0, index), parsePort(raw.slice(index + 1))] : [raw, undefined]
}

function parseVmess(uri) {
    try {
        const data = JSON.parse(decodeBase64(uri.slice(8)))
        return {
            type: 'vmess',
            name: data.ps || 'VMess Node',
            server: data.add,
            port: parsePort(data.port, 443),
            uuid: data.id,
            alterId: Number.parseInt(data.aid, 10) || 0,
            cipher: data.scy || 'auto',
            network: data.net || 'tcp',
            tls: data.tls === 'tls',
            sni: data.sni || data.host || data.add,
            ws: data.net === 'ws' ? {
                path: data.path || '/',
                headers: data.host ? { Host: data.host } : {}
            } : null,
            grpc: data.net === 'grpc' ? {
                serviceName: data.path || data.serviceName || ''
            } : null
        }
    } catch {
        return null
    }
}

function parseVless(uri) {
    try {
        const url = new URL(uri)
        const params = url.searchParams
        const security = params.get('security') || (params.get('tls') === '1' ? 'tls' : '')
        const network = params.get('type') || 'tcp'

        return {
            type: 'vless',
            name: safeDecode(url.hash.slice(1)) || 'VLESS Node',
            server: url.hostname,
            port: parsePort(url.port, 443),
            uuid: url.username,
            flow: params.get('flow') || '',
            network,
            tls: security === 'tls' || security === 'reality',
            security,
            sni: params.get('sni') || params.get('host') || url.hostname,
            ws: network === 'ws' ? {
                path: params.get('path') || '/',
                headers: params.get('host') ? { Host: params.get('host') } : {}
            } : null,
            grpc: network === 'grpc' ? {
                serviceName: params.get('serviceName') || ''
            } : null,
            reality: security === 'reality' ? {
                publicKey: params.get('pbk') || '',
                shortId: params.get('sid') || '',
                fingerprint: params.get('fp') || 'chrome',
                sni: params.get('sni') || url.hostname
            } : null
        }
    } catch {
        return null
    }
}

function parseTrojan(uri) {
    try {
        const url = new URL(uri)
        const params = url.searchParams
        return {
            type: 'trojan',
            name: safeDecode(url.hash.slice(1)) || 'Trojan Node',
            server: url.hostname,
            port: parsePort(url.port, 443),
            password: decodeUserInfo(url),
            sni: params.get('sni') || params.get('peer') || params.get('host') || url.hostname,
            alpn: params.get('alpn') ? params.get('alpn').split(',').filter(Boolean) : [],
            network: params.get('type') || 'tcp',
            ws: params.get('type') === 'ws' ? {
                path: params.get('path') || '/',
                headers: params.get('host') ? { Host: params.get('host') } : {}
            } : null
        }
    } catch {
        return null
    }
}

function parseHysteria(uri) {
    try {
        const url = new URL(uri)
        const params = url.searchParams
        return {
            type: 'hysteria',
            name: safeDecode(url.hash.slice(1)) || 'Hysteria Node',
            server: url.hostname,
            port: parsePort(url.port, 443),
            auth: params.get('auth') || decodeUserInfo(url) || '',
            up: parsePort(params.get('upmbps') || params.get('up'), 100),
            down: parsePort(params.get('downmbps') || params.get('down'), 100),
            alpn: params.get('alpn') || 'h3',
            obfs: params.get('obfs') || '',
            sni: params.get('peer') || params.get('sni') || url.hostname,
            insecure: params.get('insecure') === '1' || params.get('insecure') === 'true'
        }
    } catch {
        return null
    }
}

function parseHysteria2(uri) {
    try {
        const url = new URL(uri.replace('hy2://', 'hysteria2://'))
        const params = url.searchParams
        return {
            type: 'hysteria2',
            name: safeDecode(url.hash.slice(1)) || 'Hysteria2 Node',
            server: url.hostname,
            port: parsePort(url.port, 443),
            password: decodeUserInfo(url) || params.get('auth') || '',
            obfs: params.get('obfs') || '',
            obfsPassword: params.get('obfs-password') || params.get('obfs_password') || '',
            sni: params.get('sni') || url.hostname,
            insecure: params.get('insecure') === '1' || params.get('insecure') === 'true'
        }
    } catch {
        return null
    }
}

function parseTuic(uri) {
    try {
        const url = new URL(uri)
        const params = url.searchParams
        return {
            type: 'tuic',
            name: safeDecode(url.hash.slice(1)) || 'TUIC Node',
            server: url.hostname,
            port: parsePort(url.port, 443),
            uuid: safeDecode(url.username),
            password: safeDecode(url.password),
            token: params.get('token') || (!url.password ? safeDecode(url.username) : ''),
            congestion: params.get('congestion_control') || 'bbr',
            alpn: params.get('alpn') ? params.get('alpn').split(',').filter(Boolean) : ['h3'],
            sni: params.get('sni') || url.hostname,
            insecure: params.get('allow_insecure') === '1' || params.get('insecure') === '1',
            udpRelayMode: params.get('udp_relay_mode') || 'native'
        }
    } catch {
        return null
    }
}

function parseSnell(uri) {
    try {
        const url = new URL(uri)
        const params = url.searchParams
        return {
            type: 'snell',
            name: safeDecode(url.hash.slice(1)) || 'Snell Node',
            server: url.hostname,
            port: parsePort(url.port, 443),
            psk: decodeUserInfo(url) || params.get('psk') || '',
            version: parsePort(params.get('version') || params.get('v'), 3),
            obfs: params.get('obfs') || '',
            obfsHost: params.get('obfs-host') || params.get('obfs_host') || ''
        }
    } catch {
        return null
    }
}

function parseAnyTLS(uri) {
    try {
        const url = new URL(uri)
        const params = url.searchParams
        return {
            type: 'anytls',
            name: safeDecode(url.hash.slice(1)) || 'AnyTLS Node',
            server: url.hostname,
            port: parsePort(url.port, 443),
            password: decodeUserInfo(url) || params.get('password') || '',
            sni: params.get('sni') || params.get('peer') || params.get('host') || url.hostname,
            alpn: params.get('alpn') ? params.get('alpn').split(',').filter(Boolean) : [],
            insecure: ['1', 'true'].includes(String(params.get('insecure') || params.get('allow_insecure') || '').toLowerCase()),
            fingerprint: params.get('fp') || params.get('fingerprint') || params.get('client-fingerprint') || 'chrome',
            idleSessionCheckInterval: params.get('idle-session-check-interval') || params.get('idle_session_check_interval') || '',
            idleSessionTimeout: params.get('idle-session-timeout') || params.get('idle_session_timeout') || '',
            minIdleSession: params.has('min-idle-session')
                ? parsePort(params.get('min-idle-session'), 0)
                : (params.has('min_idle_session') ? parsePort(params.get('min_idle_session'), 0) : undefined)
        }
    } catch {
        return null
    }
}

function parseSocks(uri) {
    try {
        const normalized = uri.replace('socks://', 'socks5://')
        const url = new URL(normalized)
        return {
            type: 'socks5',
            name: safeDecode(url.hash.slice(1)) || 'SOCKS5 Node',
            server: url.hostname,
            port: parsePort(url.port, 1080),
            username: safeDecode(url.username) || '',
            password: safeDecode(url.password) || '',
            tls: false
        }
    } catch {
        return null
    }
}

function parseHttpProxy(uri) {
    try {
        const url = new URL(uri)
        if (!url.port && !url.username && !url.password && url.pathname && url.pathname !== '/') return null
        return {
            type: 'http',
            name: safeDecode(url.hash.slice(1)) || 'HTTP Node',
            server: url.hostname,
            port: parsePort(url.port, url.protocol === 'https:' ? 443 : 80),
            username: safeDecode(url.username) || '',
            password: safeDecode(url.password) || '',
            tls: url.protocol === 'https:',
            sni: url.hostname
        }
    } catch {
        return null
    }
}

function parseSSR(uri) {
    try {
        const decoded = decodeBase64(uri.slice(6))
        const [mainPart, paramsPart = ''] = decoded.split('/?')
        const parts = mainPart.split(':')
        if (parts.length < 6) return null

        const params = new URLSearchParams(paramsPart)
        const remarks = params.get('remarks')
        const protocolParam = params.get('protoparam')
        const obfsParam = params.get('obfsparam')

        return {
            type: 'ssr',
            name: remarks ? decodeBase64(remarks) : 'SSR Node',
            server: parts[0],
            port: parsePort(parts[1]),
            protocol: parts[2],
            method: parts[3],
            obfs: parts[4],
            password: decodeBase64(parts[5]),
            protocolParam: protocolParam ? decodeBase64(protocolParam) : '',
            obfsParam: obfsParam ? decodeBase64(obfsParam) : ''
        }
    } catch {
        return null
    }
}

// 国家/地区旗帜表：[旗帜, 中文/英文关键词, 两位国家代码]。
// 关键词按不区分大小写的子串匹配；字母代码按整词匹配（常见英文单词/缩写在
// AMBIGUOUS_CODES 里改为区分大小写，避免 in / it / de 之类误判）。
// 顺序有讲究：港澳台排在中国之前，印度尼西亚排在印度之前，朝鲜排在韩国之前，
// 白俄罗斯排在俄罗斯之前，否则会被更宽的关键词先命中。
const EMOJI_RULES = [
    ['🇭🇰', ['香港', 'Hong Kong', 'HongKong', '九龙', 'Kowloon', '新界', '沙田', '葵涌', '荃湾', '深港'], ['HK', 'HKG']],
    ['🇲🇴', ['澳门', '澳門', 'Macau', 'Macao'], ['MO']],
    ['🇹🇼', ['台湾', '臺灣', '台灣', '台北', '新北', '彰化', 'Taiwan'], ['TW']],
    ['🇨🇳', ['中国', '中國', 'China'], ['CN']],
    ['🇯🇵', ['日本', '东京', '東京', '大阪', '埼玉', '川日', '关西', '名古屋'], ['JP']],
    ['🇰🇵', ['朝鲜', '北韩', 'North Korea'], ['KP']],
    ['🇰🇷', ['韩国', '韓國', '南韩', '首尔', '春川'], ['KR']],
    ['🇸🇬', ['新加坡', '狮城', 'Singapore'], ['SG']],
    ['🇲🇾', ['马来西亚', '馬來西亞', 'Malaysia'], ['MY']],
    ['🇹🇭', ['泰国', '泰國', 'Thailand'], ['TH']],
    ['🇻🇳', ['越南', 'Vietnam', 'Viet Nam'], ['VN']],
    ['🇵🇭', ['菲律宾', '菲律賓', 'Philippines'], ['PH']],
    ['🇮🇩', ['印尼', '印度尼西亚', 'Indonesia'], ['ID']],
    ['🇮🇳', ['印度', 'India', '孟买'], ['IN']],
    ['🇵🇰', ['巴基斯坦', 'Pakistan'], ['PK']],
    ['🇧🇩', ['孟加拉', 'Bangladesh'], ['BD']],
    ['🇲🇲', ['缅甸', '緬甸', 'Myanmar'], ['MM']],
    ['🇰🇭', ['柬埔寨', 'Cambodia'], ['KH']],
    ['🇱🇦', ['老挝', 'Laos'], []],
    ['🇳🇵', ['尼泊尔', 'Nepal'], ['NP']],
    ['🇱🇰', ['斯里兰卡', 'Sri Lanka'], ['LK']],
    ['🇲🇳', ['蒙古', 'Mongolia'], ['MN']],
    ['🇰🇿', ['哈萨克斯坦', 'Kazakhstan'], ['KZ']],
    ['🇮🇱', ['以色列', 'Israel'], ['IL']],
    ['🇹🇷', ['土耳其', '伊斯坦布尔', 'Turkey', 'Türkiye'], ['TR']],
    ['🇦🇪', ['阿联酋', '迪拜', 'UAE', 'Dubai'], ['AE']],
    ['🇸🇦', ['沙特', 'Saudi'], ['SA']],
    ['🇶🇦', ['卡塔尔', '卡達', 'Qatar'], ['QA']],
    ['🇧🇭', ['巴林', 'Bahrain'], ['BH']],
    ['🇰🇼', ['科威特', 'Kuwait'], ['KW']],
    ['🇴🇲', ['阿曼', 'Oman'], ['OM']],
    ['🇮🇶', ['伊拉克', 'Iraq'], ['IQ']],
    ['🇮🇷', ['伊朗', 'Iran'], ['IR']],
    ['🇯🇴', ['约旦', 'Jordan'], ['JO']],
    ['🇱🇧', ['黎巴嫩', 'Lebanon'], ['LB']],
    ['🇬🇪', ['格鲁吉亚', 'Georgia'], ['GE']],
    ['🇦🇿', ['阿塞拜疆', 'Azerbaijan'], ['AZ']],
    ['🇬🇧', ['英国', '英國', 'United Kingdom', 'Britain', 'England', '伦敦', '曼彻斯特'], ['UK']],
    ['🇫🇷', ['法国', '法國', 'France', '巴黎', '马赛'], ['FR']],
    ['🇩🇪', ['德国', '德國', 'Germany', '法兰克福', '柏林', '慕尼黑'], ['DE']],
    ['🇳🇱', ['荷兰', '荷蘭', 'Netherlands', 'Holland', '阿姆斯特丹'], ['NL']],
    ['🇧🇪', ['比利时', '比利時', 'Belgium'], ['BE']],
    ['🇨🇭', ['瑞士', 'Switzerland'], ['CH']],
    ['🇦🇹', ['奥地利', '奧地利', 'Austria'], ['AT']],
    ['🇸🇪', ['瑞典', 'Sweden'], ['SE']],
    ['🇳🇴', ['挪威', 'Norway'], []],
    ['🇩🇰', ['丹麦', '丹麥', 'Denmark'], ['DK']],
    ['🇫🇮', ['芬兰', '芬蘭', 'Finland'], ['FI']],
    ['🇮🇸', ['冰岛', '冰島', 'Iceland'], []],
    ['🇮🇪', ['爱尔兰', '愛爾蘭', 'Ireland'], ['IE']],
    ['🇵🇹', ['葡萄牙', 'Portugal'], ['PT']],
    ['🇪🇸', ['西班牙', 'Spain'], ['ES']],
    ['🇮🇹', ['意大利', '義大利', 'Italy'], ['IT']],
    ['🇬🇷', ['希腊', '希臘', 'Greece'], ['GR']],
    ['🇵🇱', ['波兰', '波蘭', 'Poland'], ['PL']],
    ['🇨🇿', ['捷克', 'Czech'], ['CZ']],
    ['🇸🇰', ['斯洛伐克', 'Slovakia'], ['SK']],
    ['🇭🇺', ['匈牙利', 'Hungary'], ['HU']],
    ['🇷🇴', ['罗马尼亚', 'Romania'], ['RO']],
    ['🇧🇬', ['保加利亚', 'Bulgaria'], ['BG']],
    ['🇷🇸', ['塞尔维亚', 'Serbia'], ['RS']],
    ['🇭🇷', ['克罗地亚', 'Croatia'], ['HR']],
    ['🇸🇮', ['斯洛文尼亚', 'Slovenia'], ['SI']],
    ['🇺🇦', ['乌克兰', 'Ukraine'], ['UA']],
    ['🇧🇾', ['白俄罗斯', 'Belarus'], ['BY']],
    ['🇷🇺', ['俄罗斯', '俄羅斯', 'Russia', '莫斯科'], ['RU']],
    ['🇱🇹', ['立陶宛', 'Lithuania'], ['LT']],
    ['🇱🇻', ['拉脱维亚', 'Latvia'], ['LV']],
    ['🇪🇪', ['爱沙尼亚', 'Estonia'], ['EE']],
    ['🇲🇩', ['摩尔多瓦', 'Moldova'], ['MD']],
    ['🇲🇹', ['马耳他', 'Malta'], ['MT']],
    ['🇨🇾', ['塞浦路斯', 'Cyprus'], ['CY']],
    ['🇱🇺', ['卢森堡', 'Luxembourg'], ['LU']],
    ['🇺🇸', ['美国', '美國', 'United States', 'UnitedStates', 'America', 'USA', '洛杉矶', '圣何塞', '圣荷西', '硅谷', '圣克拉拉', '费利蒙', '西雅图', '纽约', '芝加哥', '达拉斯', '亚特兰大', '波特兰', '凤凰城', '拉斯维加斯', '华盛顿', '迈阿密', '美西', '美东'], ['US']],
    ['🇨🇦', ['加拿大', '多伦多', '温哥华', 'Canada'], ['CA']],
    ['🇲🇽', ['墨西哥', 'Mexico'], ['MX']],
    ['🇧🇷', ['巴西', 'Brazil'], ['BR']],
    ['🇦🇷', ['阿根廷', 'Argentina'], ['AR']],
    ['🇨🇱', ['智利', 'Chile'], ['CL']],
    ['🇨🇴', ['哥伦比亚', 'Colombia'], ['CO']],
    ['🇵🇪', ['秘鲁', 'Peru'], ['PE']],
    ['🇪🇨', ['厄瓜多尔', 'Ecuador'], ['EC']],
    ['🇻🇪', ['委内瑞拉', 'Venezuela'], ['VE']],
    ['🇵🇦', ['巴拿马', 'Panama'], ['PA']],
    ['🇵🇷', ['波多黎各', 'Puerto Rico'], ['PR']],
    ['🇨🇺', ['古巴', 'Cuba'], ['CU']],
    ['🇨🇷', ['哥斯达黎加', 'Costa Rica'], ['CR']],
    ['🇦🇺', ['澳大利亚', '澳大利亞', '澳洲', 'Australia', '悉尼', '墨尔本'], ['AU']],
    ['🇳🇿', ['新西兰', '紐西蘭', 'New Zealand'], ['NZ']],
    ['🇿🇦', ['南非', 'South Africa'], ['ZA']],
    ['🇪🇬', ['埃及', 'Egypt'], ['EG']],
    ['🇳🇬', ['尼日利亚', 'Nigeria'], ['NG']],
    ['🇰🇪', ['肯尼亚', 'Kenya'], ['KE']],
    ['🇲🇦', ['摩洛哥', 'Morocco'], []],
    ['🇹🇳', ['突尼斯', 'Tunisia'], ['TN']],
    ['🇩🇿', ['阿尔及利亚', 'Algeria'], ['DZ']],
    ['🇪🇹', ['埃塞俄比亚', 'Ethiopia'], ['ET']],
    ['🇬🇭', ['加纳', 'Ghana'], ['GH']],
    ['🇹🇿', ['坦桑尼亚', 'Tanzania'], ['TZ']],
    ['🇺🇬', ['乌干达', 'Uganda'], ['UG']],
    ['🇲🇺', ['毛里求斯', 'Mauritius'], ['MU']],
    ['🇸🇨', ['塞舌尔', 'Seychelles'], ['SC']]
]

// 两位字母代码里容易和英文单词/常见缩写混淆的那些：只认全大写整词。
const AMBIGUOUS_CODES = new Set([
    'IN', 'IT', 'IS', 'NO', 'BE', 'AT', 'AM', 'OR', 'ON', 'TO', 'DO', 'SO', 'WE',
    'AN', 'AS', 'BY', 'IF', 'HE', 'ME', 'MY', 'OK', 'HI', 'LA', 'PA', 'MA', 'CO',
    'US', 'ID', 'AL', 'AR', 'SI', 'TA', 'TE', 'RE', 'EN', 'DE', 'ES', 'SE'
])

// 拉丁字母关键词按“前后不是字母”整词匹配（避免 Oman 命中 Romania），
// 中文关键词按子串匹配。
const escapeRegex = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const latinWordPattern = (word, flags = 'i') => new RegExp(`(?<![A-Za-z])${escapeRegex(word)}(?![A-Za-z])`, flags)

const EMOJI_LOOKUP = EMOJI_RULES.map(([flag, words, codes = []]) => ({
    flag,
    words: words.filter(word => !/[A-Za-z]/.test(word)).map(word => word.toLocaleLowerCase()),
    latin: words.filter(word => /[A-Za-z]/.test(word)).map(word => latinWordPattern(word)),
    codes: codes.map(code => latinWordPattern(code, AMBIGUOUS_CODES.has(code) ? '' : 'i'))
}))

const FLAG_START = /^[\u{1F1E6}-\u{1F1FF}]{2}/u
const GLOBE_START = /^\u{1F310}\s*/u
const OTHER_EMOJI_START = /^[\p{Regional_Indicator}\p{Emoji_Presentation}]/u

export function addEmoji(name) {
    const text = String(name ?? '')
    if (!text) return text
    // 已经是国旗（两个 Regional Indicator）的节点名保持原样
    if (FLAG_START.test(text)) return text
    // 订阅里常见的 🌐 占位：去掉后按关键词重新判定，命中就换成对应国旗
    const hadGlobe = GLOBE_START.test(text)
    if (!hadGlobe && OTHER_EMOJI_START.test(text)) return text
    const candidate = hadGlobe ? text.replace(GLOBE_START, '') : text
    if (candidate) {
        const lower = candidate.toLocaleLowerCase()
        for (const rule of EMOJI_LOOKUP) {
            if (
                rule.words.some(word => lower.includes(word)) ||
                rule.latin.some(re => re.test(candidate)) ||
                rule.codes.some(re => re.test(candidate))
            ) {
                return `${rule.flag} ${candidate}`
            }
        }
    }
    return hadGlobe ? text : `🌐 ${text}`
}

export const base64 = {
    encode: value => Buffer.from(String(value)).toString('base64'),
    decode: decodeBase64,
    encodeUrl: encodeBase64Url
}

function decodeUserInfo(url) {
    const username = safeDecode(url.username)
    const password = safeDecode(url.password)
    return password ? `${username}:${password}` : username
}

function parsePlugin(value) {
    if (!value) return {}
    const [rawName, ...parts] = String(value).split(';')
    const plugin = rawName === 'obfs' ? 'obfs-local' : rawName
    const pluginOpts = Object.fromEntries(parts
        .map(part => part.split('=', 2))
        .filter(([key]) => key)
        .map(([key, item = '']) => [
            key === 'obfs' ? 'mode' : (key === 'obfs-host' ? 'host' : key),
            item
        ]))
    return {
        plugin,
        pluginOpts
    }
}

function isValidNode(node) {
    if (!node || !node.server || !parsePort(node.port)) return false

    switch (node.type) {
        case 'ss':
            return Boolean(node.method && node.password)
        case 'ssr':
            return Boolean(node.method && node.password && node.protocol && node.obfs)
        case 'vmess':
        case 'vless':
            return Boolean(node.uuid)
        case 'trojan':
            return Boolean(node.password)
        case 'hysteria':
            return Boolean(node.auth)
        case 'hysteria2':
            return Boolean(node.password)
        case 'tuic':
            return Boolean(node.token || (node.uuid && node.password))
        case 'snell':
            return Boolean(node.psk)
        case 'anytls':
            return Boolean(node.password)
        case 'http':
        case 'socks5':
            return true
        default:
            return false
    }
}
