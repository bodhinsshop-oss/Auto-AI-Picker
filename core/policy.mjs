export const uid = () => globalThis.crypto.randomUUID()
export const modes = ['auto', 'manual', 'compare', 'team']
export const capabilities = ['list', 'read', 'write', 'terminal', 'web', 'browser', 'app']
export const cliTypes = ['codex', 'claude-cli', 'grok-cli']
export const initialSettings = () => ({
  name: '',
  theme: 'light',
  reducedMotion: false,
  memory: '',
  permissions: {},
  rules: {},
  paidCap: 0,
  tokenCap: 0,
  maxOutput: 2048,
  autoTeam: true,
  preflight: true,
  setup: false,
})
export const clamp = (v, min, max) => Math.min(max, Math.max(min, v))
export const modelKey = (id, model) => id + '::' + model
export const monthKey = () => new Date().toISOString().slice(0, 7)
export const costText = (n) =>
  n == null ? 'Unknown' : n === 0 ? '$0' : n < 0.001 ? '<$0.001' : '$' + Number(n).toFixed(n >= 1 ? 2 : 3)
// Recent observations contain aggregate measurements, not message content.
export function observations(ledger) {
  const result = {}
  const providers = new Map()
  for (const row of ledger.slice(-500)) {
    // Rewriting is a separate workload. A quick pass isn't evidence of
    // answer quality or a fast start on a deep reasoning task.
    if (row.domain === 'preflight') continue
    const wait = !row.completed && row.tier && Number.isFinite(row.waitedMs) && row.waitedMs > 0
    if (!row.completed && !row.failure && !wait) continue
    const key = modelKey(row.provider, row.model)
    const record = (result[key] ??= { successes: 0, failures: 0, byDomain: {} })
    const time = row.finished || 0
    const tier = ['light', 'standard', 'deep'].includes(row.tier) ? row.tier : undefined
    if (wait && !row.failure) {
      if (tier) {
        record.interrupted ??= {}
        const old = record.interrupted[tier]
        if (!old || time >= old.at) record.interrupted[tier] = { ms: row.waitedMs, at: time }
      }
      continue
    }
    if (row.failure) {
      record.failures++
      record.failedAt = time
      if (row.failure === 'rate' || row.failure === 'network') providers.set(row.provider, time)
      continue
    }
    record.successes++
    record.verified = true
    if (tier) {
      if (record.interrupted?.[tier]?.at <= time) delete record.interrupted[tier]
      if (Number.isFinite(row.firstMs)) {
        record.starts ??= {}
        const recent = record.starts[tier]
        record.starts[tier] = {
          count: (recent?.count || 0) + 1,
          ms: Math.round((recent?.ms ?? row.firstMs) * 0.72 + row.firstMs * 0.28),
        }
      }
    }
    if (time >= (record.failedAt || 0)) delete record.failedAt
    if (time >= (providers.get(row.provider) || 0)) providers.delete(row.provider)
    for (const property of ['overhead', 'firstMs', 'tokensPerSecond']) {
      if (Number.isFinite(row[property]))
        record[property] = Math.round((record[property] ?? row[property]) * 0.72 + row[property] * 0.28)
    }
    if (row.domain && (row.rating === 1 || row.rating === -1)) {
      const group = (record.byDomain[row.domain] ??= { count: 0, votes: 0 })
      group.count++
      group.votes += row.rating
    }
  }
  for (const row of ledger.slice(-500)) {
    if (providers.has(row.provider)) {
      const record = result[modelKey(row.provider, row.model)]
      if (record) record.providerFailedAt = providers.get(row.provider)
    }
  }
  return result
}
export function catalog(providers, settings, stats = {}) {
  const failed = new Map()
  for (const [key, entry] of Object.entries(stats))
    if (entry.providerFailedAt) failed.set(key.split('::')[0], entry.providerFailedAt)
  return providers.flatMap((p) =>
    !p.enabled || p.status !== 'ready'
      ? []
      : (p.models || []).map((model) => {
          const key = modelKey(p.id, model.id),
            rule = settings.rules[key] || {}
          const billing = model.local ? 'local' : cliTypes.includes(p.type) ? 'plan' : 'api'
          return {
            ...model,
            key,
            name: model.name || model.id,
            provider: p.id,
            providerName: p.name,
            type: p.type,
            billing,
            access: p.access || 'ask',
            providerFailedAt: failed.get(p.id),
            ...stats[key],
            ...rule,
          }
        }),
  )
}
export function constraint(m, settings, localOnly) {
  if (m.off) return 'Disabled in model settings'
  if (!m.local && localOnly) return 'Local models only'
  if (!m.local && m.access === 'deny') return 'Sharing denied'
  if (settings.tokenCap && m.billing === 'plan') return 'A CLI cannot enforce a token cap'
  if (m.billing === 'api') {
    if (settings.paidCap === 0) return 'API spending is off'
    if (
      settings.paidCap !== null &&
      !(
        m.inputRate >= 0 &&
        m.outputRate >= 0 &&
        Number.isFinite(m.inputRate) &&
        Number.isFinite(m.outputRate)
      )
    )
      return 'Set maximum prices in Models'
  }
  return ''
}
export function promptBound(messages) {
  return 512 + messages.reduce((s, m) => s + 64 + new TextEncoder().encode(m.content).length, 0)
}
export function budgetQuote(model, messages, maxTokens) {
  const input = promptBound(messages),
    output = maxTokens
  return { tokens: input + output, cost: charge(model, input, output) }
}
export function charge(m, input, output) {
  if (m.billing !== 'api') return 0
  if (!Number.isFinite(m.inputRate) || !Number.isFinite(m.outputRate)) return null
  return Math.ceil((input * m.inputRate + output * m.outputRate) * 100) / 100000000
}
export function usage(ledger, month = monthKey()) {
  const totals = { cost: 0, tokens: 0, requests: 0, unknown: 0, pending: 0, estimated: 0 }
  for (const entry of ledger) {
    if (entry.month !== month) continue
    totals.cost += entry.cost ?? 0
    totals.tokens += entry.tokens
    totals.requests++
    if (entry.cost == null) totals.unknown++
    if (entry.pending) totals.pending++
    if (entry.estimated) totals.estimated++
  }
  return totals
}
export function canReserve(settings, totals, quote, model) {
  if (settings.tokenCap > 0 && totals.tokens + quote.tokens > settings.tokenCap)
    return 'The monthly token limit would be exceeded.'
  if (model.billing === 'api' && settings.paidCap !== null) {
    if (totals.unknown || quote.cost == null)
      return 'A billed request has no known price. Use a local or subscription model.'
    if (settings.paidCap === 0 || totals.cost + quote.cost > settings.paidCap)
      return 'The monthly API budget cannot cover this request.'
  }
  return ''
}
export function makeThread(projectId = null) {
  return {
    id: uid(),
    projectId,
    title: 'New chat',
    created: Date.now(),
    updated: Date.now(),
    mode: 'auto',
    selected: [],
    localOnly: false,
    starred: false,
    turns: [],
  }
}

export function isChatModel(m) {
  const id = m.id.toLowerCase()
  return !/\.mmproj\.|mmproj[-_.]|embedding|embed-|moderation|text-to-speech|whisper|transcribe|audio|imagen|image-|dall-e|sora|realtime|tts-|veo-|vision-preview|shieldgemma|rerank|guard[-:]/.test(
    id,
  )
}
