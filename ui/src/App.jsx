import { useEffect, useRef, useState } from 'react'

const KEY_STORAGE = 'a2a_gemini_key'

function eventTitle(evt) {
  const agent = evt.agent === 'coordinator' ? 'Coordinator' : evt.agent === 'scout' ? 'Scout' : 'Scribe'
  switch (evt.event) {
    case 'run_started': return 'Run started'
    case 'discovering': return `Discovering ${agent === 'Coordinator' ? '' : agent}`.trim()
    case 'discovered': return `${agent} discovered`
    case 'task_sent': return agent === 'Coordinator' ? 'Handoff' : `Task sent to ${agent}`
    case 'completed': return `${agent} completed`
    case 'retrying': return `${agent} retrying`
    case 'failed': return `${agent} failed`
    default: return `${agent} ${evt.event.replaceAll('_', ' ')}`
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
      return `Agent Card fetched · skills: ${(d.skills || []).join(', ')}`
    case 'task_sent':
      return d.title
        ? `top job + your profile sent to Scribe over A2A — "${d.title}"${d.company ? ` @ ${d.company}` : ''}`
        : `find ${d.role} jobs in ${d.location}`
    case 'completed':
      if (d.jobs !== undefined)
        return `found ${d.jobs} jobs — top: "${d.top_job?.title}" @ ${d.top_job?.company}`
      return `wrote ${d.bullets} bullets + cover note (${d.model}${d.dry_run ? ', demo template' : ''})`
    case 'retrying':
      return `attempt ${d.attempt} in ${d.delay_seconds}s — ${d.error}`
    case 'failed':
      return d.error || 'failed'
    default:
      return JSON.stringify(d)
  }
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
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: 'smooth' })
  }, [events])

  useEffect(() => {
    checkHealth()
    return () => sourceRef.current?.abort()
  }, [])

  // Count-up elapsed timer while a run is live.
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

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">
          <span className="logo">A2A<span className="logo-blink" /></span>
          <span className="brand-text">
            <strong>A2A Job Team</strong>
            <small>Two agents, two frameworks, one protocol</small>
          </span>
        </div>
        <div className="topbar-right">
          {savedKey ? (
            <span className="key-chip"><span className="dot dot-green" />Gemini key saved ••••{savedKey.slice(-4)}</span>
          ) : (
            <span className="key-chip"><span className="dot dot-stone" />Demo mode — template drafts</span>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => setSettingsOpen((v) => !v)}>
            {savedKey ? 'Settings' : 'Add your Gemini key'}
          </button>
        </div>
      </header>

      {settingsOpen && (
        <div className="key-panel">
          <label>
            Your Gemini API key
            <input
              type="password"
              autoComplete="off"
              placeholder={savedKey ? `Saved key ends in …${savedKey.slice(-4)} — paste a new one to replace` : 'AIza…'}
              value={keyDraft}
              onChange={(e) => setKeyDraft(e.target.value)}
            />
          </label>
          <div className="key-actions">
            <button type="button" className="btn btn-primary" onClick={saveKey} disabled={!keyDraft.trim()}>
              Save key
            </button>
            {savedKey && (
              <button type="button" className="btn btn-ghost btn-danger" onClick={removeKey}>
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
        <h1>Scout finds the job. <span className="hero-green">Scribe writes the application.</span></h1>
        <p className="hero-side">
          Watch two AI agents discover each other through Agent Cards and hand
          off work live — a LangGraph agent and a plain-Python agent, talking
          over the A2A protocol.
        </p>
      </section>

      <form
        className="run-bar"
        onSubmit={(e) => {
          e.preventDefault()
          run()
        }}
      >
        <label className="run-field">
          <span>Role</span>
          <input value={role} onChange={(e) => setRole(e.target.value)} disabled={running} />
        </label>
        <label className="run-field run-field-loc">
          <span>Location</span>
          <input value={location} onChange={(e) => setLocation(e.target.value)} disabled={running} />
        </label>
        <button type="submit" className="btn btn-primary btn-run" disabled={running}>
          {running ? `Running ${tick.toFixed(1)}s` : 'Run the team'}
        </button>
      </form>

      {(health.scout === 'down' || health.scribe === 'down') && (
        <p className="health-hint">
          {health.scout === 'down' ? 'Scout offline. ' : ''}
          {health.scribe === 'down' ? 'Scribe offline. ' : ''}
          The run may fail until both agents are up.
        </p>
      )}

      {error && <div className="error">{error}</div>}

      <div className="columns">
        <section className="panel trace-panel">
          <div className="panel-head">
            <h2>Live trace</h2>
            <span className="panel-meta">
              {running ? `${tick.toFixed(1)}s` : elapsed ? `done in ${elapsed}s` : 'idle'}
            </span>
          </div>

          <div className="agent-cards">
            <div className={`agent-card${activeAgent === 'scout' ? ' active' : ''}`}>
              <p className="agent-name"><span className={`dot ${health.scout === 'ok' ? 'dot-green' : 'dot-stone'}`} />Scout{activeAgent === 'scout' && <span className="cursor" />}</p>
              <p className="agent-meta">LangGraph · :10001 · search_jobs</p>
            </div>
            <span className="a2a-arrow">— A2A →</span>
            <div className={`agent-card${activeAgent === 'scribe' ? ' active active-blue' : ''}`}>
              <p className="agent-name"><span className={`dot ${health.scribe === 'ok' ? 'dot-blue' : 'dot-stone'}`} />Scribe{activeAgent === 'scribe' && <span className="cursor cursor-blue" />}</p>
              <p className="agent-meta">Python + Gemini · :10002 · tailor</p>
            </div>
          </div>

          <div className="feed" ref={feedRef}>
            {events.length === 0 && (
              <p className="feed-empty">
                {running ? 'Connecting…' : 'Run the team to see every handoff here, live.'}
              </p>
            )}
            {events.map((evt) => (
              <div key={evt.seq} className="feed-event">
                <span className="event-time">
                  {firstTime ? `${((new Date(evt.time).getTime() - firstTime) / 1000).toFixed(1)}s` : ''}
                </span>
                <span className={`dot ${evt.agent === 'scout' ? 'dot-green' : evt.agent === 'scribe' ? 'dot-blue' : 'dot-ink'}`} />
                <span className="event-body">
                  <strong>{eventTitle(evt)}</strong>
                  <span className="event-detail">{describeEvent(evt)}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        <div className="right-col">
          <section className="panel">
            <div className="panel-head">
              <h2>{topJob ? 'Top job' : 'Jobs found'}</h2>
              <span className="panel-meta">{jobs.length ? `${jobs.length} found` : ''}</span>
            </div>
            {!topJob && <p className="muted">No jobs yet — they appear here once Scout finishes.</p>}
            {topJob && (
              <article className="job-card top">
                <h3>{topJob.title}</h3>
                <p className="job-meta">{topJob.company} · {topJob.location}</p>
                <p className="job-tags">
                  <span className="tag tag-green">top pick — sent to Scribe</span>
                  <span className="tag">score {topJob.score}</span>
                </p>
                {topJob.snippet && <p className="job-snippet">{topJob.snippet}</p>}
                {topJob.why_it_fits && <p className="job-why">Why it fits: {topJob.why_it_fits}</p>}
                {topJob.link && (
                  <a href={topJob.link} target="_blank" rel="noreferrer">Open listing ↗</a>
                )}
              </article>
            )}
            {jobs.length > 1 && (
              <div className="job-list">
                {jobs.slice(1).map((job) => (
                  <article key={job.link || job.title} className="job-row">
                    <div>
                      <h3>{job.title}</h3>
                      <p className="job-meta">{job.company} · {job.location}</p>
                    </div>
                    <span className="tag">score {job.score}</span>
                    {job.link && (
                      <a href={job.link} target="_blank" rel="noreferrer">Open ↗</a>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Tailored application</h2>
              {app && (
                <button type="button" className="btn btn-ghost btn-small" onClick={copyApplication}>
                  {copied ? 'Copied' : 'copy'}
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
                {app.note && <p className="app-note">{app.note}</p>}
                <ul className="bullets">
                  {app.bullets.map((b, i) => (
                    <li key={i} style={{ animationDelay: `${i * 120}ms` }}>{b}</li>
                  ))}
                </ul>
                <p className="cover-note">{app.cover_note}</p>
                {app.model && <p className="model-line">written by {app.model}{savedKey ? ' with your Gemini key' : ''}</p>}
              </>
            )}
          </section>
        </div>
      </div>

      <footer>
        <span>Created with ❤ by Sushil</span>
        <span>demo · agents assist, you apply</span>
      </footer>
    </div>
  )
}
