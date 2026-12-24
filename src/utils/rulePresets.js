// Rule preset helpers shared by the converter form and the merge page.
//
// Presets come from GET /api/rules/presets, which also includes presets loaded
// from an optional `${DATA_DIR}/rules.json` mount. The static list below is
// only a fallback for when that request fails.

export const RULE_PRESET_LABELS = {
    basic: '基础兼容规则',
    standard: '标准日常分流',
    developer: '开发工具分流',
    gaming: '游戏低延迟分流',
    streaming: '流媒体服务分流',
    personal: '个人规则分流（全量规则集）'
}

export const FALLBACK_RULE_PRESETS = [
    { id: 'basic', name: 'Basic' },
    { id: 'standard', name: 'Standard' },
    { id: 'developer', name: 'Developer' },
    { id: 'gaming', name: 'Gaming' },
    { id: 'streaming', name: 'Streaming' },
    { id: 'personal', name: 'Personal' }
]

// Every preset keeps its own id as the option value, so `basic` is sent
// explicitly (Shadowrocket switches to a CONF profile only when rulePreset is
// present, and `basic` must not fall back to Base64 share links).
export function toRulePresetOptions(presets) {
    const list = Array.isArray(presets) && presets.length ? presets : FALLBACK_RULE_PRESETS
    return list
        .filter(item => item && typeof item.id === 'string' && item.id)
        .map(item => ({
            value: item.id,
            label: RULE_PRESET_LABELS[item.id] || item.name || item.id,
            description: typeof item.description === 'string' ? item.description : ''
        }))
}

export function rulePresetLabel(id, options = []) {
    const value = id || 'basic'
    const matched = Array.isArray(options) ? options.find(option => option.value === value) : null
    if (matched) return matched.label
    return RULE_PRESET_LABELS[value] || value
}

export async function loadRulePresetOptions(fetchImpl = globalThis.fetch) {
    try {
        const response = await fetchImpl('/api/rules/presets')
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return toRulePresetOptions(await response.json())
    } catch {
        return toRulePresetOptions(FALLBACK_RULE_PRESETS)
    }
}
