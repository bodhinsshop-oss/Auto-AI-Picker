import { spawn } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { constants } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { createInterface } from 'node:readline'

const isWindows = process.platform === 'win32'
const isMac = process.platform === 'darwin'
const maxLine = 2 * 1024 * 1024

const claudeModels = ['opus', 'sonnet', 'haiku'].map((id) => ({
  id,
  name: 'Claude ' + id[0].toUpperCase() + id.slice(1),
  local: false,
}))

const systemKeys = new Set([
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'WINDIR',
  'COMSPEC',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PROGRAMDATA',
  'TEMP',
  'TMP',
  'TMPDIR',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_CACHE_HOME',
  'CODEX_HOME',
])

function cleanEnv(type, cwd) {
  const env = Object.fromEntries(
    Object.entries(process.env)
      .filter(([key]) => systemKeys.has(key.toUpperCase()))
      .filter(([key]) => type === 'codex' || key.toUpperCase() !== 'CODEX_HOME'),
  )
  return {
    ...env,
    PWD: cwd,
    CI: 'true',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CLAUDE_CODE_DISABLE_ARTIFACT: '1',
  }
}

async function executable(file) {
  try {
    await access(file, isWindows ? constants.F_OK : constants.X_OK)
    return true
  } catch {
    return false
  }
}

async function windowsCodexBundle(signal) {
  const windowsDir = process.env.SystemRoot ?? process.env.WINDIR
  if (!windowsDir || !isAbsolute(windowsDir)) return null
  const file = join(windowsDir, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  if (!(await executable(file))) return null
  // Search the installed app package with a fixed command. No chat data reaches PowerShell.
  const command =
    '$p = Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1; if ($p) { Write-Output $p.InstallLocation }'
  let root
  try {
    root = (
      await runProcess(
        { file, prefix: [] },
        ['-NoProfile', '-NoLogo', '-NonInteractive', '-Command', command],
        { cwd: tmpdir(), type: 'codex', signal, timeout: 10_000 },
      )
    ).trim()
  } catch (error) {
    if (signal?.aborted) throw error
    return null
  }
  return isAbsolute(root) ? join(root, 'app', 'resources', 'codex.exe') : null
}

async function findProgram(type, signal) {
  const name = type === 'codex' ? 'codex' : 'claude'
  const directories = (process.env.PATH ?? '')
    .split(delimiter)
    .map((dir) => dir.replace(/^"(.*)"$/, '$1'))
    .filter(isAbsolute)
  const paths = [
    ...directories,
    join(homedir(), '.local', 'bin'),
    join(homedir(), '.bun', 'bin'),
    ...(isMac ? ['/opt/homebrew/bin', '/usr/local/bin'] : []),
  ]
  for (const dir of paths) {
    const file = join(dir, name + (isWindows ? '.exe' : ''))
    if (await executable(file)) return { file, prefix: [] }
  }
  if (type === 'codex' && isWindows) {
    const file = await windowsCodexBundle(signal)
    if (file && (await executable(file))) return { file, prefix: [] }
  }
  if (type === 'codex' && isMac) {
    for (const root of ['/Applications', join(homedir(), 'Applications')]) {
      const file = join(root, 'Codex.app', 'Contents', 'Resources', 'codex')
      if (await executable(file)) return { file, prefix: [] }
    }
  }
  throw new Error(
    'Install the official ' +
      (type === 'codex' ? 'Codex' : 'Claude Code') +
      ' CLI and put its executable on PATH, then reopen Auto AI Picker.',
  )
}

function runProcess(
  program,
  args,
  { cwd, type, signal, input = '', onLine, statusOnStderr = false, timeout = 120_000 },
) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    let settled = false
    let stdout = ''
    const child = spawn(program.file, [...program.prefix, ...args], {
      cwd,
      env: cleanEnv(type, cwd),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const finish = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (error) {
        child.kill()
        reject(error)
      } else {
        resolve(stdout)
      }
    }
    const abort = () => finish(signal.reason ?? new DOMException('Cancelled', 'AbortError'))
    const timer =
      timeout > 0 ? setTimeout(() => finish(new Error('The CLI connection timed out.')), timeout) : null
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()

    child.on('error', () => finish(new Error('Could not start the CLI. Check its installation.')))
    child.stdin.on('error', () => {})
    if (statusOnStderr) {
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (data) => {
        stdout += data
        if (stdout.length > maxLine) finish(new Error('CLI status response was too large.'))
      })
    } else {
      child.stderr.resume()
    }

    if (onLine) {
      const reader = createInterface({ input: child.stdout, crlfDelay: Infinity })
      reader.on('line', (line) => {
        if (settled || !line.trim()) return
        try {
          if (line.length > maxLine) throw new Error('CLI response was too large.')
          onLine(JSON.parse(line))
        } catch (error) {
          finish(error instanceof SyntaxError ? new Error('The CLI returned invalid JSON.') : error)
        }
      })
    } else {
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (data) => {
        stdout += data
        if (stdout.length > maxLine) finish(new Error('CLI response was too large.'))
      })
    }

    child.on('close', (code) =>
      finish(
        code === 0
          ? null
          : new Error(
              'The CLI could not complete this request. Check your subscription, model access and CLI version.',
            ),
      ),
    )
    if (!settled) child.stdin.end(input, 'utf8')
  })
}

async function withCLI(provider, signal, action) {
  const type = provider?.type
  if (type !== 'codex' && type !== 'claude-cli') {
    throw new Error('This CLI is unavailable in chat-only mode. Connect its API in Settings.')
  }
  signal?.throwIfAborted()
  const program = await findProgram(type, signal)
  const cwd = await mkdtemp(join(tmpdir(), 'ai-hub-chat-'))
  try {
    const run = (args, options = {}) => runProcess(program, args, { ...options, cwd, type, signal })
    let status
    try {
      status = await run(
        type === 'codex' ? ['login', 'status', '-c', 'forced_login_method="chatgpt"'] : ['auth', 'status'],
        { timeout: 15_000, statusOnStderr: type === 'codex' },
      )
    } catch (error) {
      if (signal?.aborted) throw error
      throw new Error('Sign in to your subscription in the official CLI first.')
    }
    if (type === 'codex' && !status.includes('Logged in using ChatGPT')) {
      throw new Error('Sign in to ChatGPT in Codex to use this connection.')
    }
    if (type === 'claude-cli') {
      let account
      try {
        account = JSON.parse(status)
      } catch {}
      if (account?.loggedIn !== true || account.authMethod !== 'claude.ai') {
        throw new Error('Sign in to Claude Code using your Claude subscription.')
      }
    }
    return await action(run)
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 4 }).catch(() => {})
  }
}

// Only run after the user starts the provider's login from its connection screen.
// The official client owns the browser flow and stores the resulting credentials.
export async function signInCLI(type, signal) {
  if (!['codex', 'claude-cli'].includes(type)) throw new Error('Unknown subscription client.')
  const program = await findProgram(type, signal)
  const cwd = await mkdtemp(join(tmpdir(), 'ai-hub-sign-in-'))
  try {
    const args = type === 'codex' ? ['login'] : ['auth', 'login', '--claudeai']
    await runProcess(program, args, { cwd, type, signal, timeout: 240000 })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error(
      'Sign-in did not finish. Run ' +
        (type === 'codex' ? 'codex login' : 'claude auth login --claudeai') +
        ' in your terminal, then refresh.',
    )
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 4 }).catch(() => {})
  }
}

export async function discoverCLI(provider, { signal } = {}) {
  return withCLI(provider, signal, async (run) => {
    if (provider.type === 'claude-cli') return claudeModels.map((model) => ({ ...model }))
    const models = JSON.parse(await run(['debug', 'models', '--bundled'], { timeout: 15_000 })).models
    if (!Array.isArray(models)) throw new Error('Codex did not provide a model catalog.')
    return models
      .filter((entry) => entry.visibility === 'list' && typeof entry.slug === 'string')
      .map((entry) => ({
        id: entry.slug,
        name: entry.display_name ?? entry.slug,
        context: entry.context_window,
        efforts: entry.supported_reasoning_levels?.map((level) => level.effort),
        local: false,
      }))
  })
}

export function codexChatArgs(model, effort) {
  const args = [
    'exec',
    '--json',
    '--ephemeral',
    '--skip-git-repo-check',
    '--ignore-user-config',
    '--ignore-rules',
    '--no-read-memories',
    '--no-subagents',
    '--web-search',
    'disabled',
    '--sandbox',
    'read-only',
    '--color',
    'never',
    '-c',
    'forced_login_method="chatgpt"',
    '-c',
    'model_provider="openai"',
    '-c',
    'approval_policy="never"',
    '-c',
    'mcp_servers={}',
    '-c',
    'analytics.enabled=false',
  ]
  for (const feature of [
    'shell_tool',
    'shell_snapshot',
    'hooks',
    'plugins',
    'apps',
    'view_image',
    'multi_agent',
    'multi_agent_v2',
    'skill_mcp_dependency_install',
    'code_mode_host',
  ])
    args.push('--disable', feature)
  if (['low', 'medium', 'high'].includes(effort)) args.push('-c', 'model_reasoning_effort="' + effort + '"')
  if (model) args.push('--model', model)
  return [...args, '-']
}

export function claudeChatArgs(model) {
  const args = [
    '--print',
    '--verbose',
    '--output-format',
    'stream-json',
    '--include-partial-messages',
    '--no-session-persistence',
    '--restricted',
    '--disable-slash-commands',
    '--setting-sources',
    '',
    '--settings',
    '{"disableAllHooks":true,"enabledPlugins":{},"alwaysThinkingEnabled":false,"enableArtifact":false}',
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--tools',
    '',
    '--disallowedTools',
    'mcp__*',
    '--permission-mode',
    'dontAsk',
    '--max-turns',
    '1',
  ]
  if (model) args.push('--model', model)
  return args
}

export function collectCLIOutput(type, onDelta = () => {}) {
  let text = ''
  let inputTokens
  let outputTokens
  let completed = false
  let sawClaudeDelta = false
  function emit(part) {
    if (typeof part !== 'string' || !part) return
    text += part
    onDelta(part)
  }
  function usage(value) {
    if (!value) return
    if (Number.isSafeInteger(value.input_tokens)) {
      inputTokens =
        value.input_tokens +
        (type === 'claude-cli'
          ? (value.cache_creation_input_tokens ?? 0) + (value.cache_read_input_tokens ?? 0)
          : 0)
    }
    if (Number.isSafeInteger(value.output_tokens)) outputTokens = value.output_tokens
  }
  return {
    onLine(record) {
      if (type === 'codex') {
        if (record.type === 'error' || record.type === 'turn.failed') {
          throw new Error('Codex could not answer. Check model availability and subscription limits.')
        }
        if (
          record.item &&
          ['command_execution', 'file_change', 'mcp_tool_call', 'web_search', 'collab_tool_call'].includes(
            record.item.type,
          )
        ) {
          throw new Error('Codex attempted to use a tool. Auto AI Picker ended the chat request.')
        }
        if (
          record.type === 'item.completed' &&
          record.item?.type === 'agent_message' &&
          record.item.phase !== 'commentary'
        )
          emit(record.item.text)
        if (record.type === 'turn.completed') {
          usage(record.usage)
          completed = true
        }
        return
      }
      if (
        record.type === 'system' &&
        record.subtype === 'init' &&
        (record.tools?.length ||
          record.mcp_servers?.length ||
          record.skills?.length ||
          record.plugins?.some((plugin) => plugin.path !== 'builtin' || !plugin.source?.endsWith('@builtin')))
      ) {
        throw new Error('Claude Code enabled tools or plugins. Auto AI Picker ended the chat request.')
      }
      if (
        record.type === 'stream_event' &&
        record.event?.type === 'content_block_start' &&
        record.event.content_block?.type === 'tool_use'
      ) {
        throw new Error('Claude Code attempted to use a tool. Auto AI Picker ended the chat request.')
      }
      if (
        record.type === 'stream_event' &&
        record.event?.type === 'content_block_delta' &&
        record.event.delta?.type === 'text_delta'
      ) {
        sawClaudeDelta = true
        emit(record.event.delta.text)
      }
      if (record.type === 'result') {
        if (record.is_error || record.subtype !== 'success') {
          throw new Error('Claude Code could not answer. Check model access and subscription limits.')
        }
        if (!sawClaudeDelta) emit(record.result)
        usage(record.usage)
        completed = true
      }
    },
    result() {
      if (!completed || !text.trim()) throw new Error('The CLI did not return a complete chat answer.')
      return { text, inputTokens, outputTokens }
    },
  }
}

export async function runCLI(provider, { model, effort, messages, maxTokens, signal, onDelta } = {}) {
  if (model && !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(model)) {
    throw new Error('Invalid CLI model name.')
  }
  if (
    !Array.isArray(messages) ||
    !messages.length ||
    messages.some(
      (message) =>
        !['system', 'user', 'assistant'].includes(message?.role) || typeof message.content !== 'string',
    )
  ) {
    throw new Error('Invalid CLI chat messages.')
  }
  return withCLI(provider, signal, async (run) => {
    const cap = Number.isSafeInteger(maxTokens) && maxTokens > 0 ? maxTokens : 1024
    const prompt =
      'Respond to the final user request using the messages below. ' +
      'Reply with text only. Do not use tools or take actions. Aim for no more than ' +
      cap +
      ' output tokens.\n\n' +
      messages.map((message) => message.role + ':\n' + message.content).join('\n\n')
    const output = collectCLIOutput(provider.type, onDelta)
    const args = provider.type === 'codex' ? codexChatArgs(model, effort) : claudeChatArgs(model)
    await run(args, { input: prompt, onLine: output.onLine, timeout: 0 })
    return output.result()
  })
}

