import assert from 'node:assert/strict'
import { mkdtemp, readFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { _electron } from 'playwright'
import electron from 'electron'

const profile = await mkdtemp(join(tmpdir(), 'picker-check-'))
const output = resolve('.test-artifacts')
await mkdir(output, { recursive: true })
const live = process.argv.includes('--local')
let sent = 0
const mock = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/api/tags')
    return res.end(
      JSON.stringify({
        models: ['llama3.2:3b', 'qwen2.5-coder:7b', 'deepseek-r1:8b', 'example:cloud'].map((name) => ({
          name,
          digest: 'fixture',
          size: 1e9,
        })),
      }),
    )
  if (req.url === '/api/ps') return res.end('{"models":[]}')
  if (req.url === '/api/show') return res.end('{"model_info":{},"capabilities":["completion"]}')
  if (req.url === '/api/chat') {
    sent++
    return res.end('{"message":{"content":"Local reply"},"done":true,"prompt_eval_count":3,"eval_count":2}\n')
  }
  res.writeHead(404)
  res.end()
})
if (!live) await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve))
const errors = []
let app
try {
  const env = { ...process.env, PICKER_TEST_PROFILE: profile }
  await (
    await import('node:fs/promises')
  ).writeFile(
    join(profile, 'connections.json'),
    JSON.stringify({ connections: { lmstudio: { enabled: false } } }),
  )
  if (!live) env.OLLAMA_HOST = 'http://127.0.0.1:' + mock.address().port
  app = await _electron.launch({
    executablePath: process.env.PICKER_BINARY || electron,
    args: process.env.PICKER_BINARY ? ['--user-data-dir=' + profile] : ['.'],
    env,
  })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const snap = async (name) => page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' })
  await page.locator('#prompt').waitFor({ timeout: 10000 })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.querySelector('#model')?.options.length > 1, undefined, {
    timeout: 9000,
  })
  await page.waitForFunction(async () =>
    (await window.picker.invoke('view')).providers.every((p) => p.status !== 'checking'),
  )
  const initial = await page.evaluate(() => window.picker.invoke('view'))
  assert(initial.localOnly)
  assert(initial.models.every((m) => m.local))
  assert(!initial.models.some((m) => m.id === 'example:cloud'))
  assert(!initial.route)
  await button('Code').click()
  await button('Copy name').waitFor()
  assert.equal(sent, 0)
  await snap('recommend')
  await button('Examples').click()
  await button('Reasoning').click()
  await button('Copy name').waitFor()
  await snap('examples')
  await page.locator('#model').selectOption('qwen-coder')
  await page.getByRole('heading', { name: 'Qwen Coder', exact: true }).waitFor()
  await button('My models').click()
  await button('Copy name').waitFor()
  await button('Connections').click()
  await snap('connections')
  await page.locator('details').first().locator('summary').click()
  const first = page.locator('details input').first()
  await first.click()
  await page.waitForFunction(
    (n) => document.querySelector('footer button').textContent.startsWith(n + ' available'),
    initial.models.length - 1,
  )
  await first.click()
  await page.waitForFunction(() => document.querySelector('details input')?.checked)
  await button('Auto route').click()
  await button('Start routing').click()
  await button('Copy key').waitFor()
  await snap('route')
  const request = async (model) =>
    app.evaluate(async ({ clipboard }, model) => {
      const token = clipboard.readText()
      if (!/^[\w-]{43}$/.test(token)) throw new Error('Missing test session key')
      const response = await fetch('http://127.0.0.1:47824/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'Reply with only the word hello.' }],
          max_tokens: 32,
        }),
      })
      return { status: response.status, body: await response.json() }
    }, model)
  // Keep the system clipboard untouched by capturing writes in our own Electron test process.
  await app.evaluate(({ clipboard }) => {
    let value = ''
    clipboard.writeText = (s) => {
      value = s
    }
    clipboard.readText = () => value
  })
  await button('Copy key').click()
  const reply = await request(live ? 'ollama::llama3.2:1b' : 'auto')
  assert.equal(reply.status, 200, JSON.stringify(reply))
  assert(reply.body.choices[0].message.content.trim())
  if (!live) {
    assert.equal(sent, 1)
    assert.equal(reply.body.choices[0].message.content, 'Local reply')
  }
  assert.equal((await request('unavailable')).status, 404)
  await page.getByRole('switch', { name: 'Local only' }).click()
  await button('Start routing').waitFor()
  await button('Start routing').click()
  await button('Copy key').waitFor()
  assert.equal((await request('auto')).status, 401)
  await button('Stop routing').click()
  await button('Start routing').waitFor()
  await button('Recommend').click()
  await page.locator('[aria-label="Appearance"]').selectOption('dark')
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(810, 590))
  await page.waitForFunction(() => innerWidth < 870)
  await button('Copy name').waitFor()
  await snap('compact')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(await page.locator('.flow').evaluate((e) => getComputedStyle(e).animationName), 'none')
  assert.deepEqual(errors, [])
  const saved = await readFile(join(profile, 'connections.json'), 'utf8')
  assert(!saved.includes('Reply with') && !saved.includes('rail network'))
  console.log(
    'PASS',
    live ? 'real local Ollama' : 'isolated fixture',
    'recommendations, override, connections, local routing, expired session key, compact dark mode, no prompt history',
  )
} finally {
  if (app) await app.close()
  mock.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
