// Conversion report.
//
// Every converter family can only express a subset of the protocol surface of
// the subscription it is given. Until now the converter dropped whatever it
// could not express, silently: the user compared the node count in the
// subscription with the node count in the output and had no way to tell
// whether a node was missing because the client cannot speak the protocol or
// because the conversion was broken.
//
// A report records two distinct situations:
//   * skipped  - the client cannot express this node at all; the node is not
//                in the output;
//   * degraded - the client can express the node, but not every feature of it
//                (a transport, a plugin or a rule type had to be dropped).
//
// The report is rendered as `#`-comment lines in the header of the formats
// that allow comments (YAML, Surge/Surfboard CONF, Quantumult X snippets,
// Loon, Shadowrocket) and as an HTTP response header for the formats that do
// not (Base64 share links and sing-box JSON, whose schema is strict and would
// reject an unknown field).

export function createReport() {
    return {
        skipped: new Map(),
        degraded: new Map(),
        notes: []
    }
}

function count(map, reason, times = 1) {
    const key = String(reason || 'unknown')
    map.set(key, (map.get(key) || 0) + times)
}

export function skipNode(report, reason, times = 1) {
    if (!report) return
    count(report.skipped, reason, times)
}

export function degradeNode(report, reason, times = 1) {
    if (!report) return
    count(report.degraded, reason, times)
}

export function addNote(report, text) {
    if (!report || !text) return
    if (!report.notes.includes(text)) report.notes.push(text)
}

function formatCounts(map) {
    return [...map.entries()].map(([reason, count]) => `${reason} ${count}`).join(', ')
}

// Header lines for the formats that allow `#` comments.
export function reportHeaderLines(report) {
    if (!report) return []
    const lines = []
    if (report.skipped.size) lines.push(`# Skipped nodes: ${formatCounts(report.skipped)}`)
    if (report.degraded.size) lines.push(`# Degraded: ${formatCounts(report.degraded)}`)
    for (const note of report.notes) lines.push(`# ${note}`)
    return lines
}

// Machine-readable summary, used for the HTTP response header.
export function reportSummary(report) {
    if (!report) return { skipped: {}, degraded: {}, notes: [] }
    return {
        skipped: Object.fromEntries(report.skipped),
        degraded: Object.fromEntries(report.degraded),
        notes: [...report.notes]
    }
}

// HTTP header value: the summary is JSON, so it has to be encoded to stay
// inside the latin-1 range a header value allows.
export function reportHeaderValue(report) {
    const summary = reportSummary(report)
    if (!Object.keys(summary.skipped).length &&
        !Object.keys(summary.degraded).length &&
        !summary.notes.length) {
        return ''
    }
    return encodeURIComponent(JSON.stringify(summary))
}

export function hasReport(report) {
    if (!report) return false
    return Boolean(report.skipped.size || report.degraded.size || report.notes.length)
}
