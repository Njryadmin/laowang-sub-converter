import assert from 'node:assert/strict'
import fs from 'node:fs'
import { outputInfoForTarget, supportsRulePreset } from '../shared/targets.js'
import { apiErrorMessage } from '../src/utils/apiError.js'
import { copyText } from '../src/utils/clipboard.js'
import { downloadBlob } from '../src/utils/download.js'
import {
    FALLBACK_RULE_PRESETS,
    RULE_PRESET_LABELS,
    loadRulePresetOptions,
    rulePresetLabel,
    toRulePresetOptions
} from '../src/utils/rulePresets.js'

assert.equal(apiErrorMessage('Invalid subscription URL'), '订阅地址格式无效')
assert.equal(
    apiErrorMessage({ error: 'Conversion failed', message: 'Invalid subscription URL' }),
    '订阅地址格式无效'
)
assert.equal(
    apiErrorMessage('{"error":"Custom code already exists"}'),
    '这个自定义短码已存在'
)
assert.equal(
    apiErrorMessage({ error: 'Failed to fetch subscription: HTTP 403' }),
    '拉取订阅失败：HTTP 403'
)
assert.equal(apiErrorMessage(new Error('Invalid target client')), '不支持所选目标客户端')
assert.equal(apiErrorMessage('', '自定义失败提示'), '自定义失败提示')
assert.equal(apiErrorMessage('Unmapped upstream detail'), 'Unmapped upstream detail')

let clipboardValue = ''
Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
        clipboard: {
            writeText: async value => {
                clipboardValue = value
            }
        }
    }
})
await copyText('secure-copy')
assert.equal(clipboardValue, 'secure-copy')

let fallbackValue = ''
const fallbackElement = {
    value: '',
    style: {},
    setAttribute() {},
    select() {
        fallbackValue = this.value
    },
    remove() {}
}
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
        body: { appendChild() {} },
        createElement: () => fallbackElement,
        execCommand: command => command === 'copy'
    }
})
await copyText('http-copy')
assert.equal(fallbackValue, 'http-copy')

let appended = false
let clickedWhileAttached = false
let removed = false
let revokedUrl = ''
const downloadElement = {
    href: '',
    download: '',
    rel: '',
    style: {},
    click() {
        clickedWhileAttached = appended
    },
    remove() {
        removed = true
        appended = false
    }
}

Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
        body: {
            appendChild(element) {
                assert.equal(element, downloadElement)
                appended = true
            }
        },
        createElement: tag => {
            assert.equal(tag, 'a')
            return downloadElement
        }
    }
})
const originalURL = globalThis.URL
Object.defineProperty(globalThis, 'URL', {
    configurable: true,
    value: {
        createObjectURL(blob) {
            assert.equal(blob.size, 6)
            return 'blob:download-test'
        },
        revokeObjectURL(url) {
            revokedUrl = url
        }
    }
})
const originalSetTimeout = globalThis.setTimeout
Object.defineProperty(globalThis, 'setTimeout', {
    configurable: true,
    value: callback => {
        callback()
        return 0
    }
})

downloadBlob(new Blob(['config']), 'config.yaml')
assert.equal(downloadElement.href, 'blob:download-test')
assert.equal(downloadElement.download, 'config.yaml')
assert.equal(downloadElement.rel, 'noopener')
assert.equal(downloadElement.style.display, 'none')
assert.equal(clickedWhileAttached, true)
assert.equal(removed, true)
assert.equal(revokedUrl, 'blob:download-test')
Object.defineProperty(globalThis, 'URL', { configurable: true, value: originalURL })
Object.defineProperty(globalThis, 'setTimeout', { configurable: true, value: originalSetTimeout })

const healthView = fs.readFileSync(new URL('../src/views/HealthCheck.vue', import.meta.url), 'utf8')
assert.match(healthView, /currentFilter\.value = 'all'/, 'health checks should reset stale result filters')

const presetOptions = toRulePresetOptions([
    { id: 'personal', name: 'Personal' },
    { id: 'my-rules', name: 'My Rules', description: 'custom preset' },
    { id: '', name: 'ignored' }
])
assert.deepEqual(presetOptions.map(option => option.value), ['personal', 'my-rules'])
assert.equal(presetOptions[0].label, RULE_PRESET_LABELS.personal)
assert.equal(presetOptions[1].label, 'My Rules')
assert.equal(toRulePresetOptions(null).length, FALLBACK_RULE_PRESETS.length)
assert.equal(rulePresetLabel('personal', []), RULE_PRESET_LABELS.personal)
assert.equal(rulePresetLabel('my-rules', presetOptions), 'My Rules')
assert.equal(rulePresetLabel('unknown-id', presetOptions), 'unknown-id')
assert.equal(rulePresetLabel('', []), RULE_PRESET_LABELS.personal)

// Rule presets are available to the clients whose family understands rule
// templates: every YAML target (mihomo family, Stash, classic Clash), every
// sing-box target and Shadowrocket, which switches from Base64 share links to
// a CONF profile when a preset is used.
assert.equal(supportsRulePreset('clashmeta'), true)
assert.equal(supportsRulePreset('clash'), true)
assert.equal(supportsRulePreset('stash'), true)
assert.equal(supportsRulePreset('singbox'), true)
assert.equal(supportsRulePreset('hiddify'), true)
assert.equal(supportsRulePreset('shadowrocket'), true)
assert.equal(supportsRulePreset('surge'), false)
assert.equal(supportsRulePreset('quantumultx'), false)
assert.equal(supportsRulePreset('loon'), false)
assert.equal(supportsRulePreset('v2rayn'), false)
assert.equal(outputInfoForTarget('shadowrocket', { rulePreset: 'personal' }).extension, 'conf')
assert.equal(outputInfoForTarget('shadowrocket').extension, 'txt')
assert.equal(outputInfoForTarget('shadowrocket', { rulePreset: 'personal' }).format, 'conf')
assert.equal(outputInfoForTarget('mihomo', { rulePreset: 'personal' }).format, 'yaml')

const fetchedOptions = await loadRulePresetOptions(async () => ({
    ok: true,
    json: async () => [{ id: 'personal', name: 'Personal' }, { id: 'my-rules', name: 'My Rules' }]
}))
assert.deepEqual(fetchedOptions.map(option => option.value), ['personal', 'my-rules'])
const fallbackOptions = await loadRulePresetOptions(async () => {
    throw new Error('offline')
})
assert.equal(fallbackOptions.length, FALLBACK_RULE_PRESETS.length)

for (const view of ['../src/components/AdvancedOptions.vue', '../src/views/Merge.vue']) {
    const source = fs.readFileSync(new URL(view, import.meta.url), 'utf8')
    assert.match(source, /loadRulePresetOptions/, `${view} should load rule presets from the API`)
    assert.match(source, /v-for="preset in rulePresets"/, `${view} should render presets dynamically`)
}
const converterView = fs.readFileSync(new URL('../src/views/Converter.vue', import.meta.url), 'utf8')
assert.match(converterView, /currentPresetLabel/, 'converter summary should show the preset label, not the raw id')
assert.doesNotMatch(converterView, /format === 'yaml'/, 'converter should use the shared rule-preset capability check')
for (const view of ['../src/views/Converter.vue', '../src/views/Merge.vue']) {
    const source = fs.readFileSync(new URL(view, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /format === 'yaml'/, `${view} should not hardcode the YAML-only preset check`)
    assert.match(source, /supportsRulePreset/, `${view} should import the shared supportsRulePreset helper`)
}
for (const view of ['../src/components/AdvancedOptions.vue', '../src/views/Merge.vue']) {
    const source = fs.readFileSync(new URL(view, import.meta.url), 'utf8')
    assert.match(source, /仅 YAML \/ sing-box JSON \/ Shadowrocket/, `${view} should mention the rule-template clients in the disabled hint`)
}
const resultPanel = fs.readFileSync(new URL('../src/components/ResultPanel.vue', import.meta.url), 'utf8')
assert.match(resultPanel, /outputInfoForTarget/, 'ResultPanel should derive the download extension from the output format')

console.log('frontend utility tests passed')
