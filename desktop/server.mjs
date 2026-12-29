import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual, randomUUID } from 'node:crypto'

const send = (res, status, payload) => {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(payload))
}
const limit = 128 * 1024
export class RequestError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
function check(value, message) {
  if (!value) throw new RequestError(message)
}
export function validate(body) {
  check(body && typeof body === 'object' && !Array.isArray(body), 'Send a JSON chat request.')
  const { messages, model = 'auto', stream = false, max_tokens, max_completion_tokens } = body
  check(
    typeof model === 'string' && model.length && model.length < 500,
    'Choose auto or a connected model ID.',
  )
  check(typeof stream === 'boolean', 'Use true or false for stream.')
  check(
    !body.tools?.length &&
      !body.functions?.length &&
      !body.tool_choice &&
      !body.function_call &&
      !body.response_format &&
      (!body.n || body.n === 1),
    'Only single text responses are supported.',
  )
  check(Array.isArray(messages) && messages.length && messages.length <= 128, 'Send 1 to 128 chat messages.')
  const clean = messages.map((m) => {
    check(
      ['user', 'assistant', 'system'].includes(m?.role) &&
        typeof m.content === 'string' &&
        !m.tool_calls &&
        !m.function_call,
      'Only plain text user, assistant and system messages are supported.',
    )
    return { role: m.role, content: m.content }
  })
  check(clean.at(-1).role === 'user' && clean.at(-1).content.trim(), 'End with a user message.')
  const maxTokens = max_completion_tokens ?? max_tokens ?? 2048
  check(
    Number.isSafeInteger(maxTokens) && maxTokens > 0 && maxTokens <= 8192,
    'Set max_tokens between 1 and 8192.',
  )
  return { model, messages: clean, stream, maxTokens }
}
async function readRequest(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
    throw new RequestError('Use application/json.', 415)
  if (Number(req.headers['content-length']) > limit) throw new RequestError('Request exceeds 128 KB.', 413)
  let size = 0
  const chunks = []
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > limit) throw new RequestError('Request exceeds 128 KB.', 413)
    chunks.push(chunk)
  }
  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new RequestError('Invalid JSON.')
  }
  return validate(body)
}
// Every listener gets a new session token. No browser origins or external network interfaces.
export async function listen({ list, complete, port = 47824 }) {
  const token = randomBytes(32).toString('base64url')
  const expected = Buffer.from('Bearer ' + token)
  const shutdown = new AbortController()
  let busy = false
  const server = createServer(
    { maxHeaderSize: 8192, headersTimeout: 8000, requestTimeout: 15000 },
    async (req, res) => {
      const fail = (status, message) =>
        send(res, status, { error: { message, type: 'picker_error', code: status } })
      const presented = Buffer.from(req.headers.authorization || '')
      if (
        shutdown.signal.aborted ||
        req.headers.host !== '127.0.0.1:' + req.socket.localPort ||
        req.headers.origin !== undefined ||
        req.headers['sec-fetch-site'] !== undefined ||
        presented.length !== expected.length ||
        !timingSafeEqual(expected, presented)
      )
        return fail(401, 'Use the session key from Auto AI Picker.')
      if (req.method === 'GET' && req.url === '/v1/models')
        return send(res, 200, {
          object: 'list',
          data: ['auto', ...list()].map((id) => ({
            id,
            object: 'model',
            created: 0,
            owned_by: 'auto-ai-picker',
          })),
        })
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return fail(404, 'Unknown endpoint.')
      if (busy) return fail(429, 'One request is already running. Try again shortly.')
      const cancel = new AbortController()
      res.once('close', () => cancel.abort())
      const signal = AbortSignal.any([shutdown.signal, cancel.signal, AbortSignal.timeout(180000)])
      busy = true
      try {
        const request = await readRequest(req)
        signal.throwIfAborted()
        const id = 'chatcmpl-' + randomUUID(),
          created = Math.floor(Date.now() / 1000)
        function chunk(model, delta, finish_reason = null) {
          if (res.destroyed) return
          if (!res.headersSent)
            res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            })
          res.write(
            'data: ' +
              JSON.stringify({
                id,
                created,
                model,
                object: 'chat.completion.chunk',
                choices: [{ index: 0, delta, finish_reason }],
              }) +
              '\n\n',
          )
        }
        let streamed = false
        const result = await complete(request, signal, (model, text) => {
          if (!request.stream || !text) return
          if (!streamed) chunk(model, { role: 'assistant' })
          streamed = true
          chunk(model, { content: text })
        })
        signal.throwIfAborted()
        const { model, text, inputTokens, outputTokens } = result
        if (request.stream) {
          if (!streamed) chunk(model, { role: 'assistant', content: text })
          chunk(model, {}, 'stop')
          res.end('data: [DONE]\n\n')
        } else {
          const usage =
            Number.isFinite(inputTokens) && Number.isFinite(outputTokens)
              ? {
                  prompt_tokens: inputTokens,
                  completion_tokens: outputTokens,
                  total_tokens: inputTokens + outputTokens,
                }
              : undefined
          send(res, 200, {
            id,
            created,
            model,
            object: 'chat.completion',
            choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
            usage,
          })
        }
      } catch (error) {
        if (res.headersSent) res.destroy()
        else if (error instanceof RequestError) fail(error.status, error.message)
        else if (signal.aborted) fail(504, 'Request cancelled or timed out.')
        else fail(502, 'The selected provider could not complete the request. Check Connections.')
      } finally {
        busy = false
      }
    },
  )
  server.maxConnections = 16
  server.keepAliveTimeout = 3000
  server.setTimeout(190000, (socket) => socket.destroy())
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  return {
    token,
    url: 'http://127.0.0.1:' + server.address().port + '/v1',
    close() {
      shutdown.abort()
      return new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      })
    },
  }
}
