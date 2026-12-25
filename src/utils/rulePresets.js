// Rule preset helpers shared by the converter form and the merge page.
//
// Presets come from GET /api/rules/presets, which also includes presets loaded
// from an optional `${DATA_DIR}/rules.json` mount. The static list below is
// only a fallback for when that request fails.

export const RULE_PRESET_LABELS = {
    personal: '个人规则分流（全量规则集）'
}

export const FALLBACK_RULE_PRESETS = [
    { id: 'personal', name: 'Personal' }
]

// Every preset keeps its own id as the option value, so `personal` is sent
// explicitly (Shadowrocket switches to a CONF profile only when rulePreset is
// present, and `personal` must not fall back to Base64 share links).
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
    const value = id || 'personal'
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
