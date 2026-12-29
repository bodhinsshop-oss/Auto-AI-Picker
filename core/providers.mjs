const cloudRoots = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  grok: 'https://api.x.ai/v1',
  deepseek: 'https://api.deepseek.com/v1',
}

const loopback = (host) => ['127.0.0.1', 'localhost', '[::1]'].includes(host)

export function defaultBaseUrls() {
  const configured = process.env.OLLAMA_HOST || '127.0.0.1:11434'
  let ollama = 'http://127.0.0.1:11434'
  try {
    const url = new URL(configured.includes('://') ? configured : 'http://' + configured)
    if (['0.0.0.0', '[::]'].includes(url.hostname)) url.hostname = '127.0.0.1'
    if (loopback(url.hostname)) ollama = url.origin
  } catch {}
  return { ...cloudRoots, ollama, lmstudio: 'http://127.0.0.1:1234', custom: '' }
}

function endpoint(provider) {
  let base
  try {
    base = new URL(provider.baseUrl || defaultBaseUrls()[provider.type])
  } catch {
    throw new Error('Enter a valid HTTP or HTTPS provider URL.')
  }
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  ) {
    throw new Error('Enter a valid HTTP or HTTPS base URL without credentials or query parameters.')
  }
  if (base.protocol === 'http:' && !loopback(base.hostname)) {
    throw new Error('Use HTTPS for provider connections outside this device.')
  }
  return base.href.replace(/\/+$/, '')
}

function ollamaCloud(model) {
  return Boolean(
    model.remote_host ||
    model.remote_model ||
    model.details?.remote_host ||
    /(?:[-:]cloud)(?:$|:)/i.test(model.name || model.model || model.id || ''),
  )
}

export function isLocalModel(provider, model) {
  try {
    return (
      ['ollama', 'lmstudio'].includes(provider.type) &&
      loopback(new URL(endpoint(provider)).hostname) &&
      model?.local === true &&
      !ollamaCloud(model)
    )
  } catch {
    return false
  }
}

function headersFor(type, key) {
  const headers = { 'Content-Type': 'application/json' }
  if (type === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01'
    if (key) headers['x-api-key'] = key
  } else if (type === 'gemini') {
    if (key) headers['x-goog-api-key'] = key
  } else if (key) {
    headers.Authorization = 'Bearer ' + key
  }
  return headers
}

async function request(provider, path, { key, signal, body } = {}) {
  const url = endpoint(provider) + path
  let response
  try {
    response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: headersFor(provider.type, key),
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
      signal,
    })
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortError') throw error
    throw new Error('Could not connect to the provider. Check its URL and whether it is running.')
  }
  if (response.ok) return response
  await response.body?.cancel()
  if ([401, 403].includes(response.status))
    throw new Error('The provider denied access. Check the API key and model access.')
  if (response.status === 429) throw new Error('The provider reached a usage or rate limit.')
  if (response.status >= 300 && response.status < 400)
    throw new Error('The provider redirected the request. Use its final API URL.')
  throw new Error(
    'The provider returned HTTP ' + response.status + '. Check the model and connection settings.',
  )
}

async function json(provider, path, options) {
  return (await request(provider, path, options)).json()
}

export async function discover(provider, options = {}) {
  if (!['ollama', 'lmstudio', 'custom'].includes(provider.type) && !options.key) {
    throw new Error('Add an API key to connect this provider.')
  }
  const { type } = provider
  const local = loopback(new URL(endpoint(provider)).hostname)
  if (type === 'ollama') {
    const [list, running] = await Promise.all([
      json(provider, '/api/tags', options),
      json(provider, '/api/ps', options).catch((error) => {
        if (options.signal?.aborted) throw error
        return null
      }),
    ])
    return (list.models || [])
      .filter((model) => model.name || model.model)
      .map((model) => {
        const id = model.name || model.model
        const instance = running?.models?.find((item) => (item.name || item.model) === id)
        const parameters = Number.parseFloat(model.details?.parameter_size)
        return {
          id,
          name: id,
          loaded: Boolean(instance),
          ...(instance?.context_length ? { context: instance.context_length } : {}),
          ...(Number.isFinite(parameters) && /B$/i.test(model.details.parameter_size)
            ? { parameterB: parameters }
            : {}),
          sizeBytes: model.size,
          local: local && !ollamaCloud(model) && model.size > 0 && Boolean(model.digest),
        }
      })
  }
  if (type === 'lmstudio') {
    const list = await json(provider, '/api/v1/models', options)
    return (list.models || [])
      .filter((model) => model.type === 'llm' && model.key)
      .map((model) => ({
        id: model.key,
        name: model.display_name || model.key,
        loaded: Boolean(model.loaded_instances?.length),
        ...(model.size_bytes ? { sizeBytes: model.size_bytes } : {}),
        local,
        context: model.loaded_instances?.[0]?.config?.context_length || model.max_context_length,
      }))
  }
  const models = []
  let nextPage = ''
  const maxPages = 25
  for (let page = 0; page < maxPages; page += 1) {
    const payload = await json(provider, '/models' + nextPage, options)
    if (type === 'gemini') {
      models.push(
        ...(payload.models || [])
          .filter((model) => model.supportedGenerationMethods?.includes('generateContent'))
          .map((model) => ({
            id: model.name?.replace(/^models\//, ''),
            name: model.displayName,
            context: model.inputTokenLimit,
          })),
      )
      if (!payload.nextPageToken) break
      nextPage = '?pageToken=' + encodeURIComponent(payload.nextPageToken)
    } else {
      models.push(
        ...(payload.data || []).map((model) => ({
          id: model.id,
          name: model.display_name || model.id,
          ...(model.context_length || model.context_window
            ? { context: model.context_length || model.context_window }
            : {}),
        })),
      )
      if (type !== 'anthropic' || !payload.has_more || !payload.last_id) break
      nextPage = '?after_id=' + encodeURIComponent(payload.last_id)
    }
  }
  return [...new Map(models.filter((model) => model.id).map((model) => [model.id, model])).values()]
}

function query(type, model, messages, maxTokens) {
  const system = messages
    .filter((item) => item.role === 'system')
    .map((item) => item.content)
    .join('\n\n')
  const turns = messages.filter((item) => item.role !== 'system')
  if (type === 'openai')
    return [
      '/responses',
      { model, input: messages, max_output_tokens: maxTokens, stream: true, store: false },
    ]
  if (type === 'anthropic')
    return [
      '/messages',
      { model, system: system || undefined, messages: turns, max_tokens: maxTokens, stream: true },
    ]
  if (type === 'gemini')
    return [
      '/models/' + encodeURIComponent(model.replace(/^models\//, '')) + ':streamGenerateContent?alt=sse',
      {
        systemInstruction: system ? { parts: [{ text: system }] } : undefined,
        contents: turns.map((item) => ({
          role: item.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: item.content }],
        })),
        generationConfig: { maxOutputTokens: maxTokens },
      },
    ]
  if (type === 'ollama')
    return ['/api/chat', { model, messages, stream: true, options: { num_predict: maxTokens } }]
  return [
    (type === 'lmstudio' ? '/v1' : '') + '/chat/completions',
    {
      model,
      messages,
      max_tokens: maxTokens,
      stream: true,
      stream_options: ['grok', 'deepseek', 'lmstudio'].includes(type) ? { include_usage: true } : undefined,
    },
  ]
}

async function* packets(body, ndjson) {
  const decoder = new TextDecoder()
  let buffer = ''
  let data = []
  function parse(line) {
    line = line.replace(/\r$/, '')
    if (ndjson) return line.trim() || null
    if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
    if (line.length || !data.length) return null
    const value = data.join('\n')
    data = []
    return value
  }
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true })
    let end
    while ((end = buffer.indexOf('\n')) !== -1) {
      const value = parse(buffer.slice(0, end))
      buffer = buffer.slice(end + 1)
      if (value) yield value
    }
  }
  const value = parse(buffer + decoder.decode())
  if (value) yield value
  const tail = parse('')
  if (tail) yield tail
}

function streamUpdate(type, event) {
  if (event.error || event.type === 'error' || event.type === 'response.failed') {
    throw new Error('The provider stopped the response because of an error.')
  }
  if (type === 'openai') {
    return {
      delta: ['response.output_text.delta', 'response.refusal.delta'].includes(event.type) ? event.delta : '',
      input: event.response?.usage?.input_tokens,
      output: event.response?.usage?.output_tokens,
    }
  }
  if (type === 'anthropic')
    return {
      delta: event.delta?.type === 'text_delta' ? event.delta.text : event.content_block?.text,
      input: event.message?.usage?.input_tokens ?? event.usage?.input_tokens,
      output: event.usage?.output_tokens ?? event.message?.usage?.output_tokens,
    }
  if (type === 'gemini')
    return {
      delta: (event.candidates?.[0]?.content?.parts || [])
        .filter((part) => !part.thought)
        .map((part) => part.text || '')
        .join(''),
      input: event.usageMetadata?.promptTokenCount,
      output:
        event.usageMetadata?.totalTokenCount != null && event.usageMetadata?.promptTokenCount != null
          ? event.usageMetadata.totalTokenCount - event.usageMetadata.promptTokenCount
          : event.usageMetadata?.candidatesTokenCount,
    }
  if (type === 'ollama')
    return { delta: event.message?.content, input: event.prompt_eval_count, output: event.eval_count }
  return {
    delta: event.choices?.[0]?.delta?.content,
    input: event.usage?.prompt_tokens,
    output: event.usage?.completion_tokens,
  }
}

async function confirmLocal(provider, id, options) {
  if (!['ollama', 'lmstudio'].includes(provider.type) || !loopback(new URL(endpoint(provider)).hostname)) {
    throw new Error('This project can only use models running on this computer.')
  }
  const models = await discover(provider, options)
  const model = models.find((item) => item.id === id)
  if (!isLocalModel(provider, model)) throw new Error('Could not verify this model runs on this computer.')
  const loaded = new Set(models.filter((m) => m.local && m.loaded).map((m) => m.id))
  if (provider.type !== 'ollama') return { loaded }
  const details = await json(provider, '/api/show', { ...options, body: { model: id } })
  if (ollamaCloud(details) || !details.model_info || !details.capabilities?.includes('completion')) {
    throw new Error('Ollama could not confirm this model runs on this computer.')
  }
  const max = Object.entries(details.model_info).find(([key]) => key.endsWith('.context_length'))?.[1]
  return { active: model.context, max, loaded, thinking: details.thinking }
}

// The local server may evict a resident model while loading the next one.
// Refresh only when a swap was possible. This optional metadata request
// should never turn a completed answer into a failure.
async function inventoryAfterSwitch(provider, model, runtime, onInventory, key, signal) {
  if (!onInventory || !runtime?.loaded.size || runtime.loaded.has(model) || signal?.aborted) return
  try {
    const timeout = AbortSignal.timeout(750)
    const opts = { key, signal: signal ? AbortSignal.any([signal, timeout]) : timeout }
    const ollama = provider.type === 'ollama'
    const data = await json(provider, ollama ? '/api/ps' : '/api/v1/models', opts)
    if (!Array.isArray(data.models)) return
    const active = ollama
      ? data.models.map((m) => m.name || m.model)
      : data.models.filter((m) => m.loaded_instances?.length).map((m) => m.key)
    if (!signal?.aborted) onInventory(new Set(active))
  } catch {
    // Keep the last verified snapshot. The next preflight checks again.
  }
}

export async function runProvider(
  provider,
  {
    key,
    model,
    messages,
    maxTokens = 2048,
    requiredContext,
    signal,
    onDelta,
    onLocalInventory,
    autoEffort,
    outputSchema,
    temperature,
    localOnly = false,
  } = {},
) {
  if (!model || typeof model !== 'string') throw new Error('Choose a model before sending your message.')
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 1) throw new Error('Set a positive token limit.')
  if (provider.type === 'openai' && maxTokens < 16)
    throw new Error('OpenAI requires an output limit of at least 16 tokens.')
  if (!['ollama', 'lmstudio', 'custom'].includes(provider.type) && !key)
    throw new Error('Add an API key to connect this provider.')
  const runtime = localOnly ? await confirmLocal(provider, model, { key, signal }) : null
  if (runtime?.loaded) onLocalInventory?.(runtime.loaded)
  const [path, body] = query(provider.type, model, messages, maxTokens)
  if (provider.type === 'ollama') {
    if (outputSchema) body.format = outputSchema
    if (outputSchema || temperature === 0) body.options.temperature = 0
  }
  // Use the actual server's declared choices. Some models support booleans,
  // others named levels, and some provide no effort control at all.
  const levels = runtime?.thinking?.values
  if (provider.type === 'ollama' && autoEffort === 'low' && Array.isArray(levels)) {
    if (levels.includes('low')) body.think = 'low'
    else if (levels.includes(false) && levels.includes(true)) body.think = false
  }
  if (
    provider.type === 'ollama' &&
    runtime?.max &&
    Number.isSafeInteger(requiredContext) &&
    requiredContext > (runtime.active || 4096)
  ) {
    if (outputSchema && requiredContext > runtime.max) throw new Error('The editor cannot fit this request.')
    body.options.num_ctx = Math.min(runtime.max, Math.ceil(requiredContext / 512) * 512)
  }
  const response = await request(provider, path, { key, signal, body })
  if (!response.body) throw new Error('The provider returned an empty response.')
  let text = ''
  let inputTokens
  let outputTokens
  try {
    for await (const data of packets(response.body, provider.type === 'ollama')) {
      if (data === '[DONE]') break
      const { delta, input, output } = streamUpdate(provider.type, JSON.parse(data))
      if (typeof delta === 'string' && delta) {
        text += delta
        onDelta?.(delta)
      }
      if (Number.isFinite(input)) inputTokens = input
      if (Number.isFinite(output)) outputTokens = output
    }
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortError') throw error
    if (error instanceof SyntaxError || error instanceof TypeError) {
      throw new Error('The provider returned an invalid or interrupted response.')
    }
    throw error
  }
  if (!text.trim()) throw new Error('The model returned no visible text. Try again or choose another model.')
  await inventoryAfterSwitch(provider, model, runtime, onLocalInventory, key, signal)
  return { text, inputTokens, outputTokens, ...(body.think !== undefined ? { thinking: body.think } : {}) }
}
