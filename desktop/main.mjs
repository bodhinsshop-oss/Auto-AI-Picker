import { app, BrowserWindow, clipboard, ipcMain, Menu, safeStorage, session } from 'electron'
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { defaultBaseUrls } from '../core/providers.mjs'
import { catalog, cliTypes, initialSettings, isChatModel } from '../core/policy.mjs'
import { discover, isLocalModel, runProvider } from '../core/providers.mjs'
import { discoverCLI, runCLI } from '../core/cli.mjs'
import { demoModels } from '../core/models.mjs'
import { eligible, preview, choose } from './selection.mjs'
import { listen, RequestError } from './server.mjs'

app.setName('Auto AI Picker')
app.setAppUserModelId('org.bodhin.aipicker')
if (!app.isPackaged && process.env.PICKER_TEST_PROFILE)
  app.setPath('userData', process.env.PICKER_TEST_PROFILE)
const root = app.getPath('userData')
const file = join(root, 'connections.json')
const front = pathToFileURL(join(import.meta.dirname, '../dist/index.html')).href
const bases = defaultBaseUrls()
const providers = Object.entries({
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  codex: 'ChatGPT',
  'claude-cli': 'Claude Code',
  openai: 'OpenAI API',
  anthropic: 'Claude API',
  gemini: 'Gemini',
  grok: 'Grok',
  deepseek: 'DeepSeek',
}).map(([id, name]) => ({ id, name, type: id, baseUrl: bases[id] || '', status: 'idle', models: [] }))
const local = (p) => ['ollama', 'lmstudio'].includes(p.type)
const cli = (p) => cliTypes.includes(p.type)
const prefs = { localOnly: true, paid: false, blocked: [], theme: 'system' }
let win,
  router,
  active = false,
  count = 0,
  last = '',
  revision = 0
const scans = new Map()
function load() {
  mkdirSync(root, { recursive: true })
  let data = {}
  if (existsSync(file)) {
    try {
      data = JSON.parse(readFileSync(file, 'utf8')) || {}
    } catch {
      copyFileSync(file, file + '.unreadable-' + Date.now())
    }
  }
  prefs.localOnly = data.localOnly !== false
  prefs.paid = data.paid === true
  prefs.theme = ['system', 'light', 'dark'].includes(data.theme) ? data.theme : 'system'
  if (Array.isArray(data.blocked)) prefs.blocked = data.blocked.filter((x) => typeof x === 'string')
  for (const p of providers) {
    const entry = data.connections?.[p.id]
    p.enabled = entry ? entry.enabled === true : local(p)
    p.access = local(p) ? 'deny' : 'allow'
    if (typeof entry?.sealedKey === 'string') p.sealedKey = entry.sealedKey
  }
}
function save() {
  const connections = Object.fromEntries(
    providers.map(({ id, enabled, sealedKey }) => [id, { enabled, sealedKey }]),
  )
  writeFileSync(file + '.tmp', JSON.stringify({ ...prefs, connections }), { mode: 0o600, flush: true })
  renameSync(file + '.tmp', file)
}
function keyOf(p) {
  if (!p.sealedKey) return
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows key storage is unavailable.')
  return safeStorage.decryptString(Buffer.from(p.sealedKey, 'base64'))
}
const choices = () => eligible(providers, prefs)
const view = () => ({
  ...prefs,
  version: app.getVersion(),
  examples: demoModels,
  models: choices(),
  providers: providers.map((p) => ({
    id: p.id,
    name: p.name,
    local: local(p),
    cli: cli(p),
    enabled: p.enabled,
    status: p.status,
    hasKey: !!p.sealedKey,
    error: p.error,
    models: catalog([p], initialSettings()).filter((m) => !local(p) || m.local),
  })),
  route: router ? { url: router.url, count, last, active } : null,
})
const publish = () => {
  if (win && !win.isDestroyed()) win.webContents.send('picker:change', view())
}
async function refresh(p) {
  scans.get(p.id)?.abort()
  p.models = []
  p.error = ''
  if (!p.enabled) {
    p.status = 'idle'
    publish()
    return
  }
  p.status = 'checking'
  publish()
  const control = new AbortController()
  scans.set(p.id, control)
  const signal = AbortSignal.any([control.signal, AbortSignal.timeout(cli(p) ? 35000 : 12000)])
  try {
    const found = cli(p) ? await discoverCLI(p, { signal }) : await discover(p, { signal, key: keyOf(p) })
    if (control.signal.aborted) return
    p.models = found
      .filter((m) => typeof m.id === 'string' && m.id.length > 0 && m.id.length < 400 && isChatModel(m))
      .map((m) => ({ ...m, local: isLocalModel(p, m), name: String(m.name || m.id).slice(0, 250) }))
      .filter((m) => !local(p) || m.local)
    if (!p.models.length)
      throw new Error(local(p) ? 'Load a local chat model and refresh.' : 'No chat models were found.')
    p.status = 'ready'
  } catch (e) {
    if (control.signal.aborted) return
    p.status = 'error'
    p.error = signal.aborted
      ? 'Connection timed out.'
      : cli(p)
        ? 'Install and sign in to ' + (p.type === 'codex' ? 'Codex' : 'Claude Code') + ' first.'
        : local(p)
          ? 'Start ' + p.name + ' with a local model, then refresh.'
          : 'Check your API key and model access.'
  } finally {
    if (scans.get(p.id) === control) scans.delete(p.id)
    publish()
  }
}
function stop() {
  revision++
  const old = router
  router = null
  active = false
  count = 0
  last = ''
  publish()
  return old?.close()
}
async function start() {
  if (router) return
  if (!choices().length) throw new Error('Connect and enable a model first.')
  const version = ++revision
  const next = await listen({
    list: () => choices().map((m) => m.key),
    complete: async (request, signal, delta) => {
      if (revision !== version) throw new RequestError('Session ended.', 503)
      const models = choices()
      const result = choose({ ...request, models, localOnly: prefs.localOnly })
      const selected = models.find((m) => m.key === result.key)
      const p = providers.find((item) => item.id === selected.provider)
      const options = {
        messages: request.messages,
        model: selected.id,
        signal,
        maxTokens: result.limit,
        localOnly: selected.local,
        onDelta: (chunk) => delta(selected.key, chunk),
      }
      active = true
      last = selected.name
      publish()
      try {
        const answer = cli(p) ? await runCLI(p, options) : await runProvider(p, { ...options, key: keyOf(p) })
        signal.throwIfAborted()
        if (revision === version) count++
        return { ...answer, model: selected.key }
      } finally {
        if (revision === version) {
          active = false
          publish()
        }
      }
    },
  }).catch(() => {
    throw new Error('Port 47824 is busy. Close the other router and try again.')
  })
  if (revision !== version) {
    await next.close()
    return
  }
  router = next
  publish()
}
async function handle(op, body) {
  if (op === 'view') return view()
  if (op === 'preview') return preview(body, choices(), prefs.localOnly)
  if (op === 'copyName') {
    const found = (body.example ? demoModels : choices()).find((m) => m.key === body.key)
    if (!found) throw new Error('Model no longer available.')
    clipboard.writeText(found.name)
  } else if (op === 'start') await start()
  else if (op === 'stop') await stop()
  else if (op === 'copyToken' && router) clipboard.writeText(router.token)
  else if (op === 'copyURL' && router) clipboard.writeText(router.url)
  else if (op === 'theme' && ['system', 'light', 'dark'].includes(body)) {
    prefs.theme = body
    save()
    publish()
  } else if (['connection', 'refresh', 'model', 'localOnly', 'paid'].includes(op)) {
    await stop()
    if (op === 'connection') {
      const p = providers.find((item) => item.id === body.id)
      if (!p) throw new Error('Unknown connection.')
      if (body.forget) delete p.sealedKey
      if (body.key && typeof body.key === 'string' && !local(p) && !cli(p)) {
        if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows key storage is unavailable.')
        p.sealedKey = safeStorage.encryptString(body.key.trim()).toString('base64')
      }
      p.enabled = body.enabled === true && !body.forget
      save()
      void refresh(p)
    } else if (op === 'refresh') {
      for (const p of providers) if (p.enabled) void refresh(p)
    } else {
      if (op === 'model') {
        if (!catalog(providers, initialSettings()).some((m) => m.key === body.key))
          throw new Error('Model unavailable.')
        prefs.blocked = prefs.blocked.filter((key) => key !== body.key)
        if (!body.enabled) prefs.blocked.push(body.key)
      } else prefs[op] = body === true
      save()
      publish()
    }
  }
  return view()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    win?.restore()
    win?.focus()
  })
  app.on('before-quit', () => {
    void stop()
    for (const c of scans.values()) c.abort()
  })
  app.on('window-all-closed', () => app.quit())
  app.whenReady().then(async () => {
    load()
    Menu.setApplicationMenu(null)
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, reply) => reply(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    win = new BrowserWindow({
      title: 'Auto AI Picker',
      width: 1140,
      height: 760,
      minWidth: 810,
      minHeight: 590,
      show: false,
      backgroundColor: '#f8f8f6',
      icon: join(import.meta.dirname, '../assets/icon.png'),
      webPreferences: {
        preload: join(import.meta.dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: !app.isPackaged,
        spellcheck: false,
      },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    ipcMain.handle('picker', async (event, op, body) => {
      if (
        event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url !== front
      )
        throw new Error('Untrusted window.')
      try {
        return { ok: true, value: await handle(op, body) }
      } catch (e) {
        return { ok: false, error: e.message }
      }
    })
    win.once('ready-to-show', () => win.show())
    await win.loadURL(front)
    for (const p of providers) if (p.enabled) void refresh(p)
  })
}
