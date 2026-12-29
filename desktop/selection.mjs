import { inspectTask } from '../core/intents.mjs'
import { planRoute } from '../core/router.mjs'
import { catalog, constraint, initialSettings } from '../core/policy.mjs'
import { demoModels, selectionOptions } from '../core/models.mjs'
import { RequestError } from './server.mjs'

export function eligible(providers, { localOnly, blocked = [], paid = false }) {
  const settings = { ...initialSettings(), autoTeam: false, paidCap: paid ? null : 0 }
  return catalog(providers, settings).filter(
    (m) =>
      !blocked.includes(m.key) && (m.local || m.access === 'allow') && !constraint(m, settings, localOnly),
  )
}
export function choose({
  messages,
  models,
  model = 'auto',
  maxTokens = 2048,
  localOnly = false,
  example = false,
}) {
  const text = messages.at(-1).content
  if (!text.trim() || !models.length) throw new RequestError('Connect a model or try the sample list.', 503)
  if (model !== 'auto' && !models.some((m) => m.key === model))
    throw new RequestError('That model is unavailable or turned off.', 404)
  const task = inspectTask({ text })
  const options = selectionOptions(text, models, task)
  if (!example) delete options.host
  options.settings = { ...options.settings, maxOutput: maxTokens }
  options.messages = messages
  options.localOnly = localOnly
  if (model !== 'auto') Object.assign(options, { mode: 'manual', selected: [model] })
  const {
    chosen: [pick],
  } = planRoute(options)
  return {
    key: pick.model.key,
    name: pick.model.name,
    provider: pick.model.providerName,
    reason: pick.reason,
    task: task.domain,
    tier: task.tier,
    limit: pick.allowance,
  }
}
export function preview({ prompt, model, example }, models, localOnly) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12000)
    throw new RequestError('Use 1 to 12,000 characters.')
  return choose({
    messages: [{ role: 'user', content: prompt.trim() }],
    models: example ? demoModels : models,
    localOnly: !example && localOnly,
    model,
    example,
  })
}
