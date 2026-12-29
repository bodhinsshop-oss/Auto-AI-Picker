import { readFileSync } from 'node:fs'

// The small static encoder and the example classifier live only in the main process.
// No prompt, conversation or telemetry leaves the device during prediction.
const dim = 256
const read = (file) => readFileSync(new URL(file, import.meta.url))
const json = (file) => JSON.parse(read(file).toString('utf8'))
const dot = (x, y) => {
  let sum = 0
  for (let i = 0; i < dim; i++) sum += x[i] * y[i]
  return sum
}
function createEncoder() {
  const vocab = new Map(json('encoder/vocab.json').map((token, index) => [token, index]))
  const bytes = read('encoder/vectors.bin')
  if (bytes.byteLength !== vocab.size * (4 + dim)) throw new Error('Invalid routing encoder.')
  const scales = new DataView(bytes.buffer, bytes.byteOffset, vocab.size * 4)
  const weights = new Int8Array(bytes.buffer, bytes.byteOffset + vocab.size * 4, vocab.size * dim)
  function pieces(word) {
    if (vocab.has(word)) return [vocab.get(word)]
    if (word.length > 100) return []
    const ids = []
    for (let start = 0; start < word.length;) {
      let end = word.length
      for (; end > start; end--) {
        const id = vocab.get((start ? '##' : '') + word.slice(start, end))
        if (id != null) {
          ids.push(id)
          break
        }
      }
      if (end === start) return []
      start = end
    }
    return ids
  }
  return (text) => {
    const clean = text.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '')
    const parts = clean.match(/[\p{Script=Han}]|[\p{L}\p{N}]+|[^\p{Z}\p{C}\s]/gu) || []
    const mean = new Float32Array(dim)
    for (const word of parts) {
      for (const id of pieces(word)) {
        const scale = scales.getFloat32(id * 4, true)
        for (let k = 0; k < dim; k++) mean[k] += weights[id * dim + k] * scale
      }
    }
    const norm = Math.sqrt(dot(mean, mean)) || 1
    for (let k = 0; k < dim; k++) mean[k] /= norm
    return mean
  }
}

// Regularized least squares on cosine similarities. Cholesky lets each label
// share one factorization, rebuilt once when the example set changes.
function fit(vectors, targets) {
  const n = vectors.length
  const gram = Array.from({ length: n }, () => new Float64Array(n))
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let v = dot(vectors[i], vectors[j]) + (i === j ? 0.8 : 0)
      for (let k = 0; k < j; k++) v -= gram[i][k] * gram[j][k]
      gram[i][j] = i === j ? Math.sqrt(v) : v / gram[j][j]
    }
  }
  return targets.map((values) => {
    const alpha = new Float64Array(values)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < i; j++) alpha[i] -= gram[i][j] * alpha[j]
      alpha[i] /= gram[i][i]
    }
    const weights = new Float32Array(dim)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++) alpha[i] -= gram[j][i] * alpha[j]
      alpha[i] /= gram[i][i]
      for (let j = 0; j < dim; j++) weights[j] += alpha[i] * vectors[i][j]
    }
    return weights
  })
}
const labels = [
  'light',
  'standard',
  'deep',
  'chat',
  'writing',
  'coding',
  'math',
  'analysis',
  'research',
  'tools',
  'extraction',
]
let encode
export function trainClassifier(examples = json('intent-examples.json'), targets = labels) {
  encode ??= createEncoder()
  const vectors = examples.map((x) => encode(x.text))
  const weights = fit(
    vectors,
    targets.map((label) =>
      examples.map((x) => Number(x.tier === label || x.domain === label || x.intent === label)),
    ),
  )
  return (text) => {
    const v = encode(text)
    const nearest = vectors
      .map((row, i) => [i, dot(v, row)])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7)
    const votes = new Map()
    let total = 0
    for (const [index, sim] of nearest) {
      const w = Math.max(0, sim) ** 5
      const sample = examples[index]
      for (const key of sample.intent ? [sample.intent] : [sample.tier, sample.domain])
        votes.set(key, (votes.get(key) || 0) + w)
      total += w
    }
    const scores = Object.fromEntries(
      targets.map((key, i) => [
        key,
        0.66 * dot(v, weights[i]) + (0.34 * (votes.get(key) || 0)) / (total || 1),
      ]),
    )
    const best = (keys) => keys.sort((a, b) => scores[b] - scores[a])[0]
    if (targets !== labels) {
      const ranking = targets.slice().sort((a, b) => scores[b] - scores[a])
      return {
        scores,
        label: ranking[0],
        score: scores[ranking[0]],
        margin: scores[ranking[0]] - scores[ranking[1]],
        similarity: nearest[0][1],
      }
    }
    return {
      tier: best(labels.slice(0, 3)),
      domain: best(labels.slice(3)),
      scores,
      similarity: nearest[0][1],
    }
  }
}
let predict
// Compare a request with the subject of recent work on this computer.
// No prompt vectors are stored after the decision.
export function topicScores(subject, recent) {
  encode ??= createEncoder()
  const query = encode(subject)
  return recent.map((text) => dot(query, encode(text)))
}

export function semantic(text) {
  if (!predict) predict = trainClassifier()
  return predict(text)
}

let interrupt
export function interruptPrediction(text) {
  interrupt ??= trainClassifier(json('interrupt-examples.json'), [
    'side',
    'steer',
    'stop',
    'pause',
    'clarify',
  ])
  return interrupt(text)
}

let operation
// Score the requested operation separately from the subject or model name.
// A weak match is only supporting evidence for the structural checks.
export function operationPrediction(text) {
  if (!operation) {
    const groups = json('operations.json')
    const examples = Object.entries(groups).flatMap(([intent, texts]) =>
      texts.map((sample) => ({ text: sample, intent })),
    )
    operation = trainClassifier(examples, Object.keys(groups))
  }
  return operation(text)
}

// These vectors only exist for one routing decision.
export function workVector(text) {
  encode ??= createEncoder()
  return encode(text)
}
