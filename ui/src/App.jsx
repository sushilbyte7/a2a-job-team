import { useEffect, useRef, useState } from 'react'

const KEY_STORAGE = 'a2a_gemini_key'
const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

function eventTitle(evt) {
  const agent = evt.agent === 'coordinator' ? 'Coordinator' : evt.agent === 'scout' ? 'Scout' : 'Scribe'
  switch (evt.event) {
    case 'run_started': return 'Coordinator — Run started'
    case 'discovering': return `${agent} — Discovering`
    case 'discovered': return `${agent} — Agent Card fetched`
    case 'task_sent': return agent === 'Coordinator' ? 'Coordinator — Handoff over A2A' : `${agent} — Task received`
    case 'completed':
      return evt.detail?.jobs !== undefined
        ? `${agent} — Found ${evt.detail.jobs} jobs`
        : `${agent} — Application written`
    case 'retrying': return `${agent} — Retrying`
    case 'failed': return `${agent} — Failed`
    default: return `${agent} — ${evt.event.replaceAll('_', ' ')}`
  }
}

function describeEvent(evt) {
  const d = evt.detail || {}
  switch (evt.event) {
    case 'run_started':
      return `${d.role} jobs in ${d.location}`
    case 'discovering':
      return `fetching Agent Card from ${d.url}`
    case 'discovered':
      return `skills: ${(d.skills || []).join(', ')}`
    case 'task_sent':
      return d.title
        ? `top job + your profile sent to Scribe — "${d.title}"${d.company ? ` @ ${d.company}` : ''}`
        : `find ${d.role} jobs in ${d.location}`
    case 'completed':
      if (d.jobs !== undefined)
        return `top match: "${d.top_job?.title}" @ ${d.top_job?.company}`
      return `${d.bullets} bullets + cover note (${d.model}${d.dry_run ? ', demo template' : ''})`
    case 'retrying':
      return `attempt ${d.attempt} in ${d.delay_seconds}s — ${d.error}`
    case 'failed':
      return d.error || 'failed'
    default:
      return JSON.stringify(d)
  }
}

// Animated number: eases from previous value to target (stats count-up).
function useCountUp(target, duration = 700) {
  const [value, setValue] = useState(target)
  const fromRef = useRef(target)
  useEffect(() => {
    if (target == null || reducedMotion()) {
      setValue(target)
      fromRef.current = target
      return
    }
    const from = fromRef.current ?? 0
    if (from === target) { setValue(target); return }
    const start = performance.now()
    let raf
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setValue(Math.round(from + (target - from) * eased))
      if (t < 1) raf = requestAnimationFrame(step)
      else fromRef.current = target
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])
  return value
}

// Magnetic hover: element drifts a few px toward the cursor, springs back.
function useMagnet(strength = 0.18) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el || reducedMotion() || window.matchMedia('(hover: none)').matches) return
    const move = (e) => {
      const r = el.getBoundingClientRect()
      const x = (e.clientX - r.left - r.width / 2) * strength
      const y = (e.clientY - r.top - r.height / 2) * strength
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
    }
    const leave = () => { el.style.transform = '' }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerleave', leave)
    }
  }, [strength])
  return ref
}

// Subtle 3D tilt on hover for agent cards.
function useTilt(max = 4) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el || reducedMotion() || window.matchMedia('(hover: none)').matches) return
    const move = (e) => {
      const r = el.getBoundingClientRect()
      const px = (e.clientX - r.left) / r.width - 0.5
      const py = (e.clientY - r.top) / r.height - 0.5
      el.style.transform = `perspective(700px) rotateX(${(-py * max).toFixed(2)}deg) rotateY(${(px * max).toFixed(2)}deg)`
    }
    const leave = () => { el.style.transform = '' }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerleave', leave)
    return () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerleave', leave)
    }
  }, [max])
  return ref
}

function agentProgress(events, agent, running, done) {
  if (done) return 100
  const mine = events.filter((e) => e.agent === agent)
  if (!mine.length) return running ? 6 : 0
  const last = mine[mine.length - 1].event
  if (last === 'completed') return 100
  if (last === 'task_sent') return 70
  if (last === 'discovered') return 45
  if (last === 'discovering') return 25
  if (last === 'retrying') return 55
  return 15
}

function agentStatus(events, agent, running, done) {
  const mine = events.filter((e) => e.agent === agent)
  const last = mine[mine.length - 1]?.event
  if (last === 'completed' || done) return 'Done'
  if (!running) return 'Ready'
  if (agent === 'scribe' && (last === 'task_sent' || last === 'discovered')) return 'Writing'
  if (last) return 'Working'
  return 'Waiting'
}

export default function App() {
  const [role, setRole] = useState('web developer')
  const [location, setLocation] = useState('Patna')
  const [running, setRunning] = useState(false)
  const [events, setEvents] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [elapsed, setElapsed] = useState(null)
  const [tick, setTick] = useState(0)
  const [copied, setCopied] = useState(false)
  const [health, setHealth] = useState({ scout: null, scribe: null })
  const [savedKey, setSavedKey] = useState(() => {
    try { return localStorage.getItem(KEY_STORAGE) || '' } catch { return '' }
  })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [keyDraft, setKeyDraft] = useState('')
  const feedRef = useRef(null)
  const sourceRef = useRef(null)
  const startRef = useRef(null)
  const runBtnRef = useMagnet(0.14)
  const scoutCardRef = useTilt(3.5)
  const scribeCardRef = useTilt(3.5)

  async function checkHealth() {
    try {
      const res = await fetch('/api/health')
      const data = await res.json()
      setHealth({
        scout: data.agents?.scout?.status || 'down',
        scribe: data.agents?.scribe?.status || 'down',
      })
    } catch {
      setHealth({ scout: 'down', scribe: 'down' })
    }
  }

  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [events])

  useEffect(() => {
    checkHealth()
    return () => sourceRef.current?.abort()
  }, [])

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setTick((Date.now() - startRef.current) / 1000), 100)
    return () => clearInterval(id)
  }, [running])

  function saveKey() {
    const key = keyDraft.trim()
    if (!key) return
    try { localStorage.setItem(KEY_STORAGE, key) } catch { /* private mode */ }
    setSavedKey(key)
    setKeyDraft('')
    setSettingsOpen(false)
  }

  function removeKey() {
    try { localStorage.removeItem(KEY_STORAGE) } catch { /* ignore */ }
    setSavedKey('')
    setKeyDraft('')
    setSettingsOpen(false)
  }

  async function run() {
    if (running) return
    checkHealth()
    sourceRef.current?.abort()
    setEvents([])
    setResult(null)
    setError(null)
    setElapsed(null)
    setTick(0)
    setCopied(false)
    setRunning(true)
    startRef.current = Date.now()

    const controller = new AbortController()
    sourceRef.current = controller
    try {
      const res = await fetch('/api/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // Your own key, sent only with this run. The server forwards
          // it to Scribe for this request and never stores it.
          ...(savedKey ? { 'X-Gemini-Key': savedKey } : {}),
        },
        body: JSON.stringify({ role, location }),
        signal: controller.signal,
      })
      if (!res.ok || !res.body) throw new Error(`Coordinator returned ${res.status}`)
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const data = line.slice(6)
          if (data === '[DONE]') continue
          let evt
          try { evt = JSON.parse(data) } catch { continue }
          if (evt.event === 'result') {
            setResult(evt.detail)
            if (evt.detail.error) setError(evt.detail.error)
            setElapsed(((Date.now() - startRef.current) / 1000).toFixed(1))
          } else {
            setEvents((prev) => [...prev, evt])
          }
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setError((prev) => prev || 'Lost connection to the Coordinator. Please try again.')
      }
    } finally {
      setRunning(false)
    }
  }

  function copyApplication() {
    const app = result?.application
    if (!app) return
    const text =
      `Tailored for: ${result.top_job?.title} @ ${result.top_job?.company}\n\n` +
      app.bullets.map((b) => `• ${b}`).join('\n') +
      `\n\n${app.cover_note}`
    const done = () => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done))
    } else {
      fallbackCopy(text, done)
    }
  }

  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
    done()
  }

  const jobs = result?.jobs || []
  const app = result?.application
  const topJob = jobs[0]
  const firstTime = events.length ? new Date(events[0].time).getTime() : null
  const activeAgent = running && events.length ? events[events.length - 1].agent : null
  const done = !running && !!result && !error
  const handoff = events.some((e) => e.event === 'task_sent' && e.agent === 'coordinator')
  const bothOnline = health.scout === 'ok' && health.scribe === 'ok'
  const jobsStat = useCountUp(jobs.length || null)
  const scoreStat = useCountUp(topJob?.score ?? null)
  const ringPct = topJob?.score != null ? Math.max(0, Math.min(100, topJob.score)) : 0
  const ringC = 2 * Math.PI * 34

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden="true">A2A</span>
          <span className="brand-text">
            <strong>A2A Job Team</strong>
            <small>Two agents · one protocol</small>
          </span>
        </div>
        <div className="topbar-right">
          <span className="chip chip-dark">
            <span className={`dot ${bothOnline ? 'dot-live' : 'dot-dim'}`} />
            {health.scout === null ? 'Checking agents…' : bothOnline ? 'Both agents online' : 'An agent is offline'}
          </span>
          {savedKey ? (
            <span className="chip chip-dark">Gemini key saved ••••{savedKey.slice(-4)}</span>
          ) : (
            <span className="chip chip-dark">Demo mode — template drafts</span>
          )}
          <button type="button" className="btn btn-settings" onClick={() => setSettingsOpen((v) => !v)} aria-expanded={settingsOpen}>
            {savedKey ? 'Settings' : 'Add your Gemini key'}
          </button>
        </div>
      </header>

      {settingsOpen && (
        <div className="key-panel" role="dialog" aria-label="Gemini key settings">
          <h2>Your Gemini API key</h2>
          <label>
            <span className="field-label">API key</span>
            <input
              type="password"
              autoComplete="off"
              placeholder={savedKey ? `Saved key ends in …${savedKey.slice(-4)} — paste a new one to replace` : 'AIza…'}
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
            />
          </label>
          <div className="key-actions">
            <button type="button" className="btn btn-black" onClick={saveKey} disabled={!keyDraft.trim()}>
              Save key
            </button>
            {savedKey && (
              <button type="button" className="btn btn-outline btn-danger" onClick={removeKey}>
                Remove saved key
              </button>
            )}
          </div>
          <p className="key-note">
            Your key stays in your browser (local storage) and is sent only with
            your own run — the server never stores it. Once saved, you will not
            be asked again on this browser. Get a free key from{' '}
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
              Google AI Studio
            </a>
            .
          </p>
        </div>
      )}

      <section className="hero">
        <div className="hero-main">
          <p className="eyebrow">Live agent collaboration</p>
          <h1 className="headline" aria-label="Scout finds the job. Scribe writes the application.">
            <span className="word" style={{ animationDelay: '0ms' }}>Scout</span>{' '}
            <span className="word" style={{ animationDelay: '70ms' }}>finds</span>{' '}
            <span className="word" style={{ animationDelay: '140ms' }}>the</span>{' '}
            <span className="word" style={{ animationDelay: '210ms' }}>job.</span>
            <br />
            <span className="word word-yellow" style={{ animationDelay: '300ms' }}>Scribe</span>{' '}
            <span className="word word-yellow word-underline" style={{ animationDelay: '380ms' }}>writes</span>{' '}
            <span className="word" style={{ animationDelay: '460ms' }}>the</span>
            <br />
            <span className="word" style={{ animationDelay: '540ms' }}>application.</span>
          </h1>
        </div>
        <div className="hero-side">
          <p>
            Watch a LangGraph agent and a plain-Python agent discover each other
            through Agent Cards and hand off work — live, over the A2A protocol.
          </p>
          <dl className="stats">
            <div>
              <dt>Jobs found</dt>
              <dd>{jobs.length ? jobsStat : '—'}</dd>
            </div>
            <div>
              <dt>Top score</dt>
              <dd>{topJob?.score != null ? scoreStat : '—'}</dd>
            </div>
            <div>
              <dt>Elapsed</dt>
              <dd>{running ? `${tick.toFixed(1)}s` : elapsed ? `${elapsed}s` : '—'}</dd>
            </div>
          </dl>
        </div>
      </section>

      <form
        className="run-bar"
        onSubmit={(e) => {
          e.preventDefault()
          run()
        }}
      >
        <label className="run-field">
          <span className="field-label">Role</span>
          <input value={role} onChange={(e) => setRole(e.target.value)} disabled={running} />
        </label>
        <label className="run-field">
          <span className="field-label">Location</span>
          <input value={location} onChange={(e) => setLocation(e.target.value)} disabled={running} />
        </label>
        <button type="submit" ref={runBtnRef} className={`btn btn-run${running ? ' is-running' : ''}`} disabled={running}>
          {running ? (
            <>Running · {tick.toFixed(1)}s <span className="spinner" aria-hidden="true" /></>
          ) : (
            'Run the team'
          )}
        </button>
      </form>

      {(health.scout === 'down' || health.scribe === 'down') && (
        <p className="health-hint">
          {health.scout === 'down' ? 'Scout offline. ' : ''}
          {health.scribe === 'down' ? 'Scribe offline. ' : ''}
          The run may fail until both agents are up.
        </p>
      )}

      {error && <div className="error" role="alert">{error}</div>}

      <div className="columns">
        <section className="card trace-card">
          <div className="card-head">
            <h2>Live trace</h2>
            <span className={`pill${running ? ' pill-live' : ''}`}>
              {running ? <><span className="dot dot-live" /> Streaming</> : elapsed ? `Done in ${elapsed}s` : 'Idle'}
            </span>
          </div>

          <div className="agent-cards">
            <div
              ref={scoutCardRef}
              className={`agent-card${activeAgent === 'scout' ? ' active' : ''}${agentStatus(events, 'scout', running, done) === 'Done' ? ' is-done' : ''}`}
            >
              <div className="agent-top">
                <span className="agent-avatar avatar-scout" aria-hidden="true">S</span>
                <span className="agent-id">
                  <strong>Scout</strong>
                  <small>LangGraph · find_jobs</small>
                </span>
                <span className="agent-state">{agentStatus(events, 'scout', running, done)}</span>
              </div>
              <div className="progress" aria-hidden="true">
                <span style={{ width: `${agentProgress(events, 'scout', running, done)}%` }} />
              </div>
            </div>

            <div className={`handoff${handoff ? ' fired' : ''}${running && !handoff ? ' waiting' : ''}`} aria-hidden="true">
              <span className="handoff-label">A2A</span>
              <svg viewBox="0 0 64 12" className="handoff-arrow">
                <line x1="0" y1="6" x2="54" y2="6" />
                <path d="M54 1 L63 6 L54 11" fill="none" />
                {handoff && <circle className="packet" r="3" cy="6" />}
              </svg>
            </div>

            <div
              ref={scribeCardRef}
              className={`agent-card${activeAgent === 'scribe' ? ' active active-scribe' : ''}${agentStatus(events, 'scribe', running, done) === 'Done' ? ' is-done' : ''}`}
            >
              <div className="agent-top">
                <span className="agent-avatar avatar-scribe" aria-hidden="true">Sc</span>
                <span className="agent-id">
                  <strong>Scribe</strong>
                  <small>Python + Gemini · tailor</small>
                </span>
                <span className="agent-state">{agentStatus(events, 'scribe', running, done)}</span>
              </div>
              <div className="progress" aria-hidden="true">
                <span style={{ width: `${agentProgress(events, 'scribe', running, done)}%` }} />
              </div>
            </div>
          </div>

          <div className="feed" ref={feedRef}>
            {events.length === 0 && (
              <p className="feed-empty">
                {running ? 'Connecting…' : 'Run the team to see every handoff here, live.'}
              </p>
            )}
            {events.map((evt, i) => (
              <div key={evt.seq} className="feed-event" style={{ animationDelay: `${Math.min(i, 6) * 40}ms` }}>
                <span className="event-time">
                  {firstTime ? `${((new Date(evt.time).getTime() - firstTime) / 1000).toFixed(1)}s` : ''}
                </span>
                <span className={`dot dot-event ${evt.agent === 'scout' ? 'dot-scout' : evt.agent === 'scribe' ? 'dot-scribe' : 'dot-coord'}`} />
                <span className="event-body">
                  <strong>{eventTitle(evt)}</strong>
                  <span className="event-detail">{describeEvent(evt)}</span>
                </span>
              </div>
            ))}
          </div>

          <div className="trace-chips">
            <span className="tag tag-outline">Agent Cards</span>
            <span className="tag tag-outline">SSE trace</span>
            <span className="tag tag-outline">Your key stays in your browser</span>
          </div>
        </section>

        <div className="right-col">
          <section className="card">
            <div className="card-head">
              <h2>{topJob ? 'Top job' : 'Jobs found'}</h2>
              <span className="pill">{topJob ? 'Sent to Scribe' : jobs.length ? `${jobs.length} found` : 'Waiting'}</span>
            </div>
            {!topJob && (
              <p className="muted">
                {running ? 'Scout is searching — matches land here.' : 'No jobs yet — they appear here once Scout finishes.'}
              </p>
            )}
            {topJob && (
              <article className="top-job">
                <div className="top-job-main">
                  <h3>{topJob.title}</h3>
                  <p className="job-meta">{topJob.company} · {topJob.location}</p>
                  <p className="job-tags">
                    <span className="tag">Top pick</span>
                    {topJob.link && (
                      <a className="tag tag-link" href={topJob.link} target="_blank" rel="noreferrer">Open listing ↗</a>
                    )}
                  </p>
                  {topJob.snippet && <p className="job-snippet">{topJob.snippet}</p>}
                  {topJob.why_it_fits && <p className="job-why">Why it fits — {topJob.why_it_fits}</p>}
                </div>
                {topJob.score != null && (
                  <div className="score-ring" role="img" aria-label={`Match score ${topJob.score} of 100`}>
                    <svg viewBox="0 0 84 84">
                      <circle className="ring-track" cx="42" cy="42" r="34" />
                      <circle
                        className="ring-value"
                        cx="42" cy="42" r="34"
                        strokeDasharray={ringC}
                        strokeDashoffset={ringC * (1 - ringPct / 100)}
                      />
                    </svg>
                    <span className="ring-num">{scoreStat}</span>
                    <span className="ring-label">match</span>
                  </div>
                )}
              </article>
            )}
            {jobs.length > 1 && (
              <div className="job-list">
                {jobs.slice(1).map((job) => (
                  <article key={job.link || job.title} className="job-row">
                    <div className="job-row-main">
                      <h3>{job.title}</h3>
                      <p className="job-meta">{job.company} · {job.location}</p>
                    </div>
                    {job.score != null && <span className="score-pill">{job.score}</span>}
                    {job.link && (
                      <a className="job-open" href={job.link} target="_blank" rel="noreferrer">Open ↗</a>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Tailored application</h2>
              {app && (
                <button type="button" className={`btn btn-copy${copied ? ' is-copied' : ''}`} onClick={copyApplication}>
                  {copied ? 'Copied ✓' : 'Copy'}
                </button>
              )}
            </div>
            {!app && (
              <p className="muted">
                Scribe drafts from your real profile only — nothing invented.
                You review and apply yourself.
              </p>
            )}
            {app && (
              <>
                <p className="draft-note">
                  Drafted from your real profile only — nothing invented. You review and apply.
                </p>
                {app.note && <p className="app-note">{app.note}</p>}
                <ul className="bullets">
                  {app.bullets.map((b, i) => (
                    <li key={i} style={{ animationDelay: `${i * 130}ms` }}>{b}</li>
                  ))}
                </ul>
                <blockquote className="cover-note">“{app.cover_note}”</blockquote>
                {app.model && (
                  <p className="model-line">
                    Written by {app.model}{savedKey && !app.note ? ' with your saved key' : ''}
                  </p>
                )}
              </>
            )}
          </section>
        </div>
      </div>

      <footer>
        <span>Created with ❤ by Sushil</span>
        <span>Demo · agents assist, you apply</span>
      </footer>
    </div>
  )
}
