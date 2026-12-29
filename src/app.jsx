import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  ShieldCheck,
  Copy,
  Check,
  Waypoints,
  Plug,
  Network,
  SlidersHorizontal,
  RefreshCw,
  LockKeyhole,
  Sun,
  Moon,
  Monitor,
  ChevronDown,
  X,
  ScanText,
  Code2,
  PenLine,
  Brain,
  Power,
  Unplug,
  Trash2,
  KeyRound,
  AlertCircle,
} from 'lucide-react'
import { markBranches, markNodes } from './brand.mjs'
import './style.css'

const { invoke, onChange } = window.picker
const labels = {
  chat: 'Conversation',
  coding: 'Code',
  math: 'Math',
  analysis: 'Analysis',
  research: 'Research',
  tools: 'Tools',
  writing: 'Writing',
  extraction: 'Data extraction',
}
const modes = [
  ['pick', 'Recommend', Waypoints],
  ['route', 'Auto route', Network],
  ['models', 'Connections', Plug],
]
const examples = [
  [
    Code2,
    'Code',
    'Find the bug when this gets an empty list. Add a regression test.\n\nconst first = xs => xs[0].trim()',
  ],
  [
    PenLine,
    'Writing',
    'Make this note sound warmer and keep it short.\n\nI have your draft. I will send feedback tomorrow.',
  ],
  [
    Brain,
    'Reasoning',
    'Compare two designs for a city rail network. Show the tradeoffs in travel time, capacity and cost. Explain what could change your recommendation.',
  ],
]
function Mark() {
  return (
    <svg className="mark" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="17" />
      <g fill="none" stroke="white" strokeWidth="3">
        {markBranches.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      {markNodes.map(([x, y]) => (
        <circle key={x + ':' + y} cx={x} cy={y} r="4" fill="white" />
      ))}
    </svg>
  )
}
function Signal({ answer }) {
  const index = answer ? ['light', 'standard', 'deep'].indexOf(answer.tier) : 1
  return (
    <svg className={'signal ' + (answer ? 'live' : '')} viewBox="0 0 330 150" aria-hidden="true">
      {[-1, 0, 1].map((v, i) => (
        <g key={i} className={index === i ? 'lit' : ''}>
          <path d={'M32 75 H103 C170 75 158 ' + (75 + v * 52) + ' 224 ' + (75 + v * 52) + ' H294'} />
          {index === i && (
            <path
              className="flow"
              d={'M32 75 H103 C170 75 158 ' + (75 + v * 52) + ' 224 ' + (75 + v * 52) + ' H294'}
            />
          )}
          <circle cx="294" cy={75 + v * 52} r="12" />
          <circle className="dot" cx="294" cy={75 + v * 52} r="4" />
        </g>
      ))}
      <g className="lit">
        <circle cx="32" cy="75" r="16" />
        <circle className="dot" cx="32" cy="75" r="5" />
      </g>
    </svg>
  )
}
function Toggle({ value, label, change, disabled = false }) {
  return (
    <button
      type="button"
      aria-label={label}
      role="switch"
      aria-checked={value}
      disabled={disabled}
      className="toggle"
      onClick={() => change(!value)}
    >
      <i />
    </button>
  )
}
function CopyButton({ label = 'Copy', onCopy }) {
  const [done, set] = useState(false)
  useEffect(() => {
    if (done) {
      const t = setTimeout(() => set(false), 1600)
      return () => clearTimeout(t)
    }
  }, [done])
  return (
    <button
      className="secondary"
      onClick={async () => {
        if ((await onCopy()) !== false) set(true)
      }}
    >
      {done ? <Check /> : <Copy />}
      {done ? 'Copied' : label}
    </button>
  )
}
function Recommend({ data, tab, prompt, setPrompt, example, setExample, manual, setManual }) {
  const [answer, set] = useState(null),
    [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const area = useRef()
  const models = example ? data.examples : data.models
  const manualKey = models.some((m) => m.key === manual) ? manual : 'auto'
  const signature = JSON.stringify([prompt, manualKey, example, models.map((m) => m.key), data.localOnly])
  const [last, save] = useState('')
  const current = last === signature ? answer : null
  useEffect(() => {
    let cancel = false
    if (!prompt.trim() || !models.length) {
      set(null)
      fail('')
      wait(false)
      return
    }
    wait(true)
    fail('')
    const timer = setTimeout(async () => {
      try {
        const result = await invoke('preview', { prompt, model: manualKey, example })
        if (!cancel) {
          save(signature)
          set(result)
        }
      } catch (e) {
        if (!cancel) fail(e.message)
      } finally {
        if (!cancel) wait(false)
      }
    }, 200)
    return () => {
      cancel = true
      clearTimeout(timer)
    }
  }, [signature])
  return (
    <>
      <div className="intro">
        <div>
          <h1>
            Which model <em>fits?</em>
          </h1>
          <p>Type a prompt to see a recommendation as you write.</p>
        </div>
        <div className="pills" aria-label="Model source">
          <button
            aria-pressed={!example}
            onClick={() => {
              setExample(false)
              setManual('auto')
            }}
          >
            My models
          </button>
          <button
            aria-pressed={example}
            onClick={() => {
              setExample(true)
              setManual('auto')
            }}
          >
            Examples
          </button>
        </div>
      </div>
      <div className="grid">
        <section className="compose pane">
          <div className="row">
            <label className="micro" htmlFor="prompt">
              Your prompt
            </label>
            {prompt ? (
              <button
                className="quiet"
                onClick={() => {
                  setPrompt('')
                  area.current.focus()
                }}
              >
                <X /> Clear
              </button>
            ) : (
              <ScanText />
            )}
          </div>
          <textarea
            id="prompt"
            ref={area}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="What are you working on?"
            maxLength={12000}
            spellCheck="false"
          />
          <div className="examples">
            {examples.map(([Icon, name, sample]) => (
              <button
                key={name}
                onClick={() => {
                  setPrompt(sample)
                  area.current.focus()
                }}
              >
                <Icon />
                {name}
              </button>
            ))}
          </div>
          <div className="line" />
          <div className="row model">
            <label htmlFor="model">Model</label>
            <div className="select">
              <select id="model" value={manualKey} onChange={(e) => setManual(e.target.value)}>
                <option value="auto">Auto · {models.length} available</option>
                {models.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.name}
                    {m.providerName ? ' · ' + m.providerName : ''}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
          </div>
          <div className="small">
            <LockKeyhole />
            {example
              ? 'Sample profiles only. No account needed.'
              : 'Your prompt stays here. Recommendations run locally.'}
          </div>
        </section>
        <section className="result pane" aria-live="polite" aria-atomic="true">
          <div className="row">
            <span className="micro">
              <i className="pin" />
              {example ? 'Example' : manualKey === 'auto' ? 'Recommendation' : 'Your selection'}
            </span>
            {current && <span className="tag">{labels[current.task] || current.task}</span>}
          </div>
          <div className="diagram">
            <Signal answer={current} />
          </div>
          <div className="verdict">
            {!models.length ? (
              <>
                <h2>Connect a model</h2>
                <p>Use your own connections, or explore the picker with six example profiles.</p>
                <div className="actions">
                  <button className="primary" onClick={() => tab('models')}>
                    Connections <ArrowRight />
                  </button>
                  <button className="quiet" onClick={() => setExample(true)}>
                    Try examples
                  </button>
                </div>
              </>
            ) : current ? (
              <>
                <h2>{current.name}</h2>
                <p>
                  {current.reason.replace('stronger reasoning about analysis', 'a more detailed analysis')}
                </p>
                <div className="row bottom">
                  <span>
                    {current.provider || 'Sample profile'} · {current.tier} effort
                  </span>
                  <CopyButton
                    label="Copy name"
                    onCopy={() => invoke('copyName', { key: current.key, example })}
                  />
                </div>
              </>
            ) : (
              <>
                <h2>{busy ? 'Choosing…' : error ? 'Try again' : 'Ready when you are.'}</h2>
                <p>{error || 'A model and the reason for the pick will appear here.'}</p>
              </>
            )}
          </div>
        </section>
      </div>
    </>
  )
}
function Route({ data, tab, act }) {
  const { route, models, localOnly } = data
  const [working, lock] = useState(false)
  const running = !!route
  return (
    <>
      <div className="intro">
        <div>
          <h1>
            Route <em>automatically.</em>
          </h1>
          <p>Let a compatible app use your enabled models through a local connection.</p>
        </div>
      </div>
      <div className="grid">
        <section className="pane settings">
          <div className="row">
            <span className="micro">
              <i className={'pin ' + (running ? 'green' : 'gray')} />
              {running ? 'Listening' : 'Stopped'}
            </span>
            <Network />
          </div>
          <h2>{running ? 'Connect your app' : 'Start a session'}</h2>
          <p>
            Choose an OpenAI-compatible chat provider in your app. Set its model to <b>auto</b>, then enter
            the base URL and session key below.
          </p>
          <div className="field">
            <label>Base URL</label>
            <div className="row">
              <code>{route?.url || 'http://127.0.0.1:47824/v1'}</code>
              {running && <CopyButton onCopy={() => act('copyURL')} />}
            </div>
          </div>
          <div className="field">
            <label>Session key</label>
            <div className="row">
              <code>{running ? '••••••••••••' : 'Created when you start'}</code>
              {running && <CopyButton label="Copy key" onCopy={() => act('copyToken')} />}
            </div>
          </div>
          <button
            className={running ? 'danger' : 'primary'}
            disabled={working || (!models.length && !running)}
            onClick={async () => {
              lock(true)
              await act(running ? 'stop' : 'start')
              lock(false)
            }}
          >
            <Power />
            {running ? 'Stop routing' : 'Start routing'}
          </button>
        </section>
        <section className="pane details">
          <div className="row">
            <span className="micro">Session scope</span>
            <ShieldCheck />
          </div>
          <h2>
            {models.length} {models.length === 1 ? 'model' : 'models'} available
          </h2>
          <p>
            {localOnly
              ? 'Only verified local models can receive requests.'
              : 'Selected providers may receive full conversations.'}
            {!localOnly && data.paid ? ' API requests may incur charges.' : ''}
          </p>
          <div className="list">
            {models.map((m) => (
              <div key={m.key} className="row">
                <b>{m.name}</b>
                <span>{m.providerName}</span>
              </div>
            ))}
          </div>
          <button className="quiet" onClick={() => tab('models')}>
            <SlidersHorizontal /> Manage connections
          </button>
          {running && (
            <div className="small">
              {route.active ? 'Routing now' : route.count + ' completed'}
              {route.last ? ' · ' + route.last : ''}
            </div>
          )}
          <div className="notice">
            Only share the key with apps you trust. Anyone with it on this PC can send requests. Stopping or
            closing the picker expires it.
          </div>
        </section>
      </div>
    </>
  )
}
function Provider({ provider: p, data, act }) {
  const [key, edit] = useState('')
  const api = !p.cli && !p.local
  const submit = async () => {
    const ok = await act('connection', { id: p.id, enabled: true, key })
    if (ok) edit('')
  }
  return (
    <div className="provider">
      <div className="row">
        <div>
          <b>{p.name}</b>
          <p className={p.status === 'error' ? 'warn' : ''}>
            {p.status === 'error'
              ? p.error
              : p.status === 'checking'
                ? 'Connecting…'
                : p.status === 'ready'
                  ? p.models.length + ' detected'
                  : api
                    ? p.hasKey
                      ? 'Key saved on this computer'
                      : 'API key required'
                    : p.cli
                      ? 'Use your signed-in CLI'
                      : 'Local server'}
          </p>
        </div>
        <Toggle
          label={'Enable ' + p.name}
          value={p.enabled}
          disabled={api && !p.hasKey && !p.enabled}
          change={(enabled) => act('connection', { id: p.id, enabled })}
        />
      </div>
      {api && (
        <div className="key">
          <input
            aria-label={p.name + ' API key'}
            type="password"
            value={key}
            autoComplete="off"
            placeholder={p.hasKey ? 'Replace saved key' : 'Enter API key'}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && key.trim()) void submit()
            }}
          />
          <button className="secondary" disabled={!key.trim()} onClick={submit}>
            Connect
          </button>
          {p.hasKey && (
            <button
              className="quiet"
              aria-label={'Remove ' + p.name + ' key'}
              title="Forget key"
              onClick={() => act('connection', { id: p.id, forget: true })}
            >
              <Trash2 />
            </button>
          )}
        </div>
      )}
      {p.models.length > 0 && (
        <details>
          <summary>Choose models</summary>
          {p.models.map((m) => (
            <label className="check" key={m.key}>
              <input
                type="checkbox"
                checked={!data.blocked.includes(m.key)}
                onChange={(e) => act('model', { key: m.key, enabled: e.target.checked })}
              />
              {m.name}
            </label>
          ))}
        </details>
      )}
    </div>
  )
}
function Connections({ data, act }) {
  return (
    <>
      <div className="intro">
        <div>
          <h1>
            Your <em>connections.</em>
          </h1>
          <p>
            Choose which models to use.{' '}
            {data.localOnly
              ? 'Local only excludes subscriptions and APIs.'
              : 'Connected cloud providers can receive requests.'}
          </p>
        </div>
        <button className="secondary" onClick={() => act('refresh')}>
          <RefreshCw /> Refresh
        </button>
      </div>
      {data.route && (
        <p className="notice">Changing connections or permissions will stop the current routing session.</p>
      )}
      <div className="grid connect">
        <div>
          <section className="pane">
            <h2>On this computer</h2>
            {data.providers
              .filter((p) => p.local)
              .map((p) => (
                <Provider key={p.id} provider={p} data={data} act={act} />
              ))}
          </section>
          <section className="pane">
            <h2>Subscriptions</h2>
            <p>Install and sign in to Codex or Claude Code first. Plan limits apply.</p>
            {data.providers
              .filter((p) => p.cli)
              .map((p) => (
                <Provider key={p.id} provider={p} data={data} act={act} />
              ))}
          </section>
        </div>
        <section className="pane">
          <div className="row">
            <h2>API providers</h2>
            <KeyRound />
          </div>
          <p>Keys are encrypted by Windows. API connections can incur charges when routing is on.</p>
          <div className="row paid">
            <b>Allow metered APIs</b>
            <Toggle label="Allow metered APIs" value={data.paid} change={(paid) => act('paid', paid)} />
          </div>
          {data.providers
            .filter((p) => !p.local && !p.cli)
            .map((p) => (
              <Provider key={p.id} provider={p} data={data} act={act} />
            ))}
        </section>
      </div>
      {data.localOnly && (
        <p className="notice">
          Local only is on. Turn it off in the top bar to include subscriptions or APIs.
        </p>
      )}
    </>
  )
}
function App() {
  const [data, update] = useState(null),
    [tab, go] = useState('pick'),
    [error, fail] = useState(''),
    [prompt, setPrompt] = useState(''),
    [example, setExample] = useState(false),
    [manual, setManual] = useState('auto')
  const main = useRef()
  const act = async (op, body) => {
    fail('')
    try {
      await invoke(op, body)
      return true
    } catch (e) {
      fail(e.message)
      return false
    }
  }
  useEffect(() => {
    const off = onChange(update)
    invoke('view')
      .then(update)
      .catch((e) => fail(e.message))
    return off
  }, [])
  useEffect(() => {
    if (data) document.documentElement.dataset.theme = data.theme
  }, [data?.theme])
  useEffect(() => {
    main.current?.scrollTo(0, 0)
  }, [tab])
  if (!data) return <p>{error || 'Opening Auto AI Picker…'}</p>
  const theme = { light: Sun, dark: Moon, system: Monitor },
    Theme = theme[data.theme]
  return (
    <>
      <header>
        <div className="brand">
          <Mark />
          Auto AI Picker<span className="beta">Beta</span>
        </div>
        <div className="tools">
          <LockKeyhole />
          Local only
          <Toggle label="Local only" value={data.localOnly} change={(v) => act('localOnly', v)} />
          <span className="divider" />
          <div className="select">
            <Theme />
            <select aria-label="Appearance" value={data.theme} onChange={(e) => act('theme', e.target.value)}>
              {Object.keys(theme).map((t) => (
                <option key={t} value={t}>
                  {t[0].toUpperCase() + t.slice(1)}
                </option>
              ))}
            </select>
            <ChevronDown />
          </div>
        </div>
      </header>
      <nav>
        {modes.map(([id, title, Icon]) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => go(id)}>
            <Icon />
            {title}
            {id === 'route' && data.route ? <i className="pin green" /> : null}
          </button>
        ))}
      </nav>
      <main ref={main}>
        <div className="content">
          {error && (
            <div role="alert" className="notice">
              <AlertCircle />
              {error}
              <button className="quiet" onClick={() => fail('')} aria-label="Dismiss">
                <X />
              </button>
            </div>
          )}
          {tab === 'pick' ? (
            <Recommend {...{ data, prompt, setPrompt, example, setExample, manual, setManual }} tab={go} />
          ) : tab === 'route' ? (
            <Route data={data} tab={go} act={act} />
          ) : (
            <Connections data={data} act={act} />
          )}
        </div>
      </main>
      <footer>
        <button className="quiet" onClick={() => go('models')}>
          <i className={'pin ' + (data.models.length ? 'green' : 'gray')} />
          {data.models.length} available · {data.localOnly ? 'Local only' : 'Connected providers'}
        </button>
        <button className="quiet" onClick={() => go('route')}>
          {data.route ? (
            <>
              <Network /> Routing on
            </>
          ) : (
            <>
              <Unplug /> Routing off
            </>
          )}
        </button>
      </footer>
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
