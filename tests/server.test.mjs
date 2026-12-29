import test from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { once } from 'node:events'
import { listen } from '../desktop/server.mjs'
const payload = { model: 'auto', messages: [{ role: 'user', content: 'Hi' }] }
async function setup(
  t,
  complete = async (req, signal, delta) => {
    delta('a', 'It ')
    delta('a', 'works')
    return { text: 'It works', model: 'a', inputTokens: 5, outputTokens: 2 }
  },
) {
  const router = await listen({ port: 0, list: () => ['a'], complete })
  t.after(() => router.close())
  const auth = { Authorization: 'Bearer ' + router.token, 'Content-Type': 'application/json' }
  const post = (data = payload, headers = {}) =>
    fetch(router.url + '/chat/completions', {
      method: 'POST',
      headers: { ...auth, ...headers },
      body: JSON.stringify(data),
    })
  return { router, auth, post }
}
test('Loopback, session key, host and browser origin restrictions', async (t) => {
  const { router, auth, post } = await setup(t)
  assert(router.url.startsWith('http://127.0.0.1:'))
  assert.equal((await post(payload, { Authorization: 'Bearer wrong' })).status, 401)
  assert.equal((await post(payload, { Origin: 'https://example.org' })).status, 401)
  assert.equal((await fetch(router.url + '/models')).status, 401)
  const req = request(router.url + '/models', { headers: { ...auth, Host: 'example.org' } })
  req.end()
  const [res] = await once(req, 'response')
  assert.equal(res.statusCode, 401)
  res.resume()
  const data = await (await fetch(router.url + '/models', { headers: auth })).json()
  assert.deepEqual(
    data.data.map((m) => m.id),
    ['auto', 'a'],
  )
})
test('No tool execution or malformed inputs, and a bounded request size', async (t) => {
  const { post } = await setup(t, () => {
    throw new Error('Provider must not run')
  })
  for (const obj of [
    { messages: [] },
    { messages: [{ role: 'tool', content: 'x' }] },
    { tools: [{}] },
    { response_format: {} },
    { max_tokens: -2 },
    { stream: 1 },
    { model: 12 },
  ])
    assert.equal((await post({ ...payload, ...obj })).status, 400)
  assert.equal((await post(payload, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await post({ ...payload, note: 'a'.repeat(132000) })).status, 413)
})
test('Non-streaming and streaming text, usage and no caching', async (t) => {
  const { post } = await setup(t)
  const result = await post()
  assert.equal(result.headers.get('cache-control'), 'no-store')
  const json = await result.json()
  assert.equal(json.choices[0].message.content, 'It works')
  assert.equal(json.usage.total_tokens, 7)
  const stream = await post({ ...payload, stream: true })
  const packets = (await stream.text()).trim().split('\n\n')
  assert.equal(packets.pop(), 'data: [DONE]')
  assert.equal(packets.map((p) => JSON.parse(p.slice(6)).choices[0].delta.content).join(''), 'It works')
})
test('Internal messages do not reach clients', async (t) => {
  const { post } = await setup(t, async () => {
    throw new Error('private error details')
  })
  const result = await post()
  assert.equal(result.status, 502)
  assert(!/private error details/.test(await result.text()))
})
test('No overlapping completions', async (t) => {
  const started = Promise.withResolvers(),
    done = Promise.withResolvers()
  const { post } = await setup(t, async () => {
    started.resolve()
    await done.promise
    return { model: 'a', text: 'ok' }
  })
  const first = post()
  await started.promise
  try {
    assert.equal((await post()).status, 429)
  } finally {
    done.resolve()
  }
  assert.equal((await first).status, 200)
})
test('Stop cancels pending work and prevents reuse of a session key', async () => {
  const started = Promise.withResolvers(),
    cancelled = Promise.withResolvers()
  const first = await listen({
    port: 0,
    list: () => [],
    complete: async (req, signal) => {
      started.resolve()
      await once(signal, 'abort')
      cancelled.resolve()
      throw new Error('Stopped')
    },
  })
  const headers = { Authorization: 'Bearer ' + first.token, 'Content-Type': 'application/json' }
  const pending = fetch(first.url + '/chat/completions', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  }).catch(() => null)
  await started.promise
  await first.close()
  await cancelled.promise
  await pending
  const second = await listen({ port: Number(new URL(first.url).port), list: () => [] })
  try {
    assert.equal((await fetch(second.url + '/models', { headers })).status, 401)
  } finally {
    await second.close()
  }
})
