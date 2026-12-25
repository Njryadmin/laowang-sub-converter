import express from 'express'
import { parseSubscription } from '../utils/parsers.js'
import { convertToTargetDetailed } from '../utils/converters.js'
import { reportHeaderValue, reportSummary } from '../utils/report.js'
import { applyNodeOptions } from '../utils/nodes.js'
import { contentTypeForTarget, extensionForTarget, isSupportedTarget, normalizeTarget, supportedTargets } from '../utils/targets.js'
import { fetchSubscriptionContent } from '../utils/subscription.js'

const router = express.Router()

router.get('/', async (req, res) => {
    try {
        const {
            target: rawTarget,
            url,
            emoji = '1',
            udp = '1',
            scert = '0',
            sort = '0',
            include = '',
            exclude = '',
            rename = '',
            rulePreset = ''
        } = req.query

        const target = normalizeTarget(rawTarget)
        if (!target || !isSupportedTarget(target)) {
            return res.status(400).json({
                error: 'Invalid target client',
                supported: supportedTargets()
            })
        }

        if (!url) {
            return res.status(400).json({ error: 'Subscription URL is required' })
        }

        const rawContent = await fetchSubscriptionContent(url)
        const nodes = applyNodeOptions(parseSubscription(rawContent), {
            include,
            exclude,
            sort: sort === '1',
            emoji: emoji === '1',
            rename
        })

        if (!nodes.length) {
            return res.status(422).json({ error: 'No supported nodes found in subscription' })
        }

        const { content: output, report } = convertToTargetDetailed(nodes, target, {
            udp: udp === '1',
            skipCert: scert === '1',
            rulePreset
        })
        if (!output || !output.trim()) {
            return res.status(422).json({ error: 'No nodes can be converted to the selected target client' })
        }

        const outputOptions = { rulePreset: typeof rulePreset === 'string' ? rulePreset.trim() : '' }
        res.setHeader('Content-Type', contentTypeForTarget(target, outputOptions))
        res.setHeader('Content-Disposition', `attachment; filename="config.${extensionForTarget(target, outputOptions)}"`)
        // Formats that cannot carry `#` comments (Base64 share links, sing-box
        // JSON) report what they could not express through this header.
        const reportValue = reportHeaderValue(report)
        if (reportValue) res.setHeader('X-Laowang-Report', reportValue)
        res.send(output)
    } catch (error) {
        console.error('Conversion error:', error)
        res.status(error.status || 500).json({ error: 'Conversion failed', message: error.message })
    }
})

export default router
