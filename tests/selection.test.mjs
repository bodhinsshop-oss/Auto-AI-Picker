import test from 'node:test'
import assert from 'node:assert/strict'
import { eligible, choose, preview } from '../desktop/selection.mjs'
import { demoModels } from '../core/models.mjs'
const providers = [
  {
    id: 'ollama',
    name: 'Ollama',
    type: 'ollama',
    enabled: true,
    status: 'ready',
    access: 'deny',
    models: [{ id: 'llama3.2:3b', local: true }],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    type: 'openai',
    enabled: true,
    status: 'ready',
    access: 'allow',
    models: [{ id: 'gpt-5', local: false }],
  },
  {
    id: 'claude-cli',
    name: 'Claude Code',
    type: 'claude-cli',
    enabled: true,
    status: 'ready',
    access: 'allow',
    models: [{ id: 'sonnet', local: false }],
  },
]
const messages = [{ role: 'user', content: 'Write a short thank you note.' }]
test('Local only takes precedence over paid API and plan permissions', () => {
  const ms = eligible(providers, { paid: true, localOnly: true })
  assert.deepEqual(
    ms.map((m) => m.key),
    ['ollama::llama3.2:3b'],
  )
  assert.throws(() => choose({ models: ms, messages, model: 'openai::gpt-5' }), /unavailable/)
})
test('API billing, disabling a model and disconnecting a provider are independent', () => {
  assert.equal(eligible(providers, { localOnly: false, paid: false }).length, 2)
  assert.equal(eligible(providers, { localOnly: false, paid: true }).length, 3)
  assert.equal(
    eligible(
      providers.map((p) => ({ ...p, enabled: p.type !== 'openai' })),
      { localOnly: false, paid: true },
    ).length,
    2,
  )
  const ms = eligible(providers, {
    localOnly: false,
    paid: true,
    blocked: ['ollama::llama3.2:3b', 'openai::gpt-5'],
  })
  assert.equal(choose({ models: ms, messages }).key, 'claude-cli::sonnet')
  assert.throws(() => choose({ models: [], messages }), /Connect/)
})
test('Explicit choices stay in the selected catalog and never change the model pool', () => {
  const models = eligible(providers, { localOnly: false, paid: true })
  for (const m of models) assert.equal(choose({ messages, models, model: m.key }).key, m.key)
  assert.throws(() => choose({ models, messages, model: 'qwen-coder' }), /unavailable/)
  for (const m of demoModels)
    assert.equal(preview({ prompt: 'Check this code.', example: true, model: m.key }, [], true).key, m.key)
  assert.throws(() => preview({ prompt: '', example: true }, [], false), /characters/)
})
test('The same prompt and candidates give the same preview and routed pick', () => {
  const models = eligible(providers, { localOnly: false, paid: true })
  for (const prompt of [
    'Hi there',
    'Solve a math problem with a full proof',
    'Compare three approaches to parsing HTML in a small browser.',
    'Write a script to remove blank lines.',
  ]) {
    const picked = preview({ prompt }, models, false)
    assert.equal(picked.key, choose({ messages: [{ role: 'user', content: prompt }], models }).key)
    assert(picked.reason.length > 0)
  }
})
