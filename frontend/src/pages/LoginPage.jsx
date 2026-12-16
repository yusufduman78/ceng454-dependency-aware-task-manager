import { useState } from 'react'
import { useAuth } from '../auth.jsx'
import { ErrorAlert, useTitle } from '../components/ui.jsx'
import { LanguageSwitch, useI18n } from '../i18n/index.jsx'
import { ThemeToggle } from '../theme.jsx'

const DEMO_PASSWORD = '1234'
// Demo data is opt-in, so production builds list the accounts only when asked to.
const SHOW_DEMO = import.meta.env.DEV || import.meta.env.VITE_DEMO_ACCOUNTS === 'true'
const TEAM = ['Ahmet Emir Coşkun', 'İshak Bedir Yorgancı', 'Yusuf Duman']

const DEMO_USERS = [
  ['aec', 'login.demoOwner'],
  ['bob', 'common.member'],
  ['carol', 'common.member'],
  ['emre', 'login.demoNoProject'],
  ['admin', 'role.admin'],
]

// A small picture of what the app tracks: a chain of tasks, colored by state,
// with the critical path in amber.
function MiniGraph() {
  const { t } = useI18n()
  const nodes = [
    { x: 10, y: 20, label: `#1 ${t('login.graphSchema')}`, c: 'var(--done)' },
    { x: 10, y: 120, label: `#2 ${t('login.graphAuth')}`, c: 'var(--done)' },
    { x: 160, y: 70, label: `#3 ${t('login.graphBoard')}`, c: 'var(--progress)' },
    { x: 310, y: 20, label: `#4 ${t('login.graphReports')}`, c: 'var(--blocked)' },
    { x: 310, y: 120, label: `#5 ${t('login.graphDemo')}`, c: 'var(--blocked)' },
  ]
  const edges = [[0, 2, true], [1, 2, false], [2, 3, false], [2, 4, true]]
  const W = 118
  const H = 36
  return (
    <svg className="mini-graph" viewBox="0 0 440 170" aria-hidden="true">
      {edges.map(([a, b, crit]) => {
        const s = nodes[a]
        const e = nodes[b]
        const x1 = s.x + W
        const y1 = s.y + H / 2
        const x2 = e.x
        const y2 = e.y + H / 2
        const mx = (x1 + x2) / 2
        return <path key={`${a}-${b}`} className={`mg-edge ${crit ? 'crit' : ''}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} />
      })}
      {nodes.map((n) => (
        <g key={`${n.x},${n.y}`} transform={`translate(${n.x},${n.y})`}>
          <rect width={W} height={H} rx="8" style={{ stroke: n.c }} />
          <circle cx="14" cy={H / 2} r="4" style={{ fill: n.c }} />
          <text x="26" y={H / 2 + 4}>{n.label}</text>
        </g>
      ))}
    </svg>
  )
}

export default function LoginPage() {
  const { t } = useI18n()
  useTitle(t('login.title'))
  const { login, register } = useAuth()
  const [mode, setMode] = useState('login')
  const [form, setForm] = useState({ username: '', password: '', full_name: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (mode === 'login') await login(form.username, form.password)
      else await register(form)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-shell min-vh-100">
      <aside className="login-aside d-flex flex-column justify-content-between p-5">
        <div className="d-flex align-items-center gap-2 fw-semibold">
          <img src="/favicon.svg" width="28" height="28" alt="" />
          {t('app.name')}
        </div>
        <div>
          <h2 className="aside-title mb-3">{t('login.asideTitle')}</h2>
          <p className="aside-lede mb-4">
            {t('login.asideLede')}
          </p>
          <MiniGraph />
        </div>
        <div className="signal-legend">
          <span><span className="signal-dot" style={{ background: 'var(--done)' }} />{t('status.done')}</span>
          <span><span className="signal-dot" style={{ background: 'var(--progress)' }} />{t('status.in_progress')}</span>
          <span><span className="signal-dot" style={{ background: 'var(--blocked)' }} />{t('common.blocked')}</span>
          <span><span className="signal-dot" style={{ background: 'var(--critical)' }} />{t('reports.critical')}</span>
        </div>
      </aside>
      <main className="login-main">
        <div className="position-absolute top-0 end-0 m-3 d-flex align-items-center gap-2">
          <LanguageSwitch variant="secondary" />
          <ThemeToggle />
        </div>
        <div className="card shadow-sm border-0 login-card">
          <div className="card-body p-4 p-md-5">
            <div className="mb-4">
              <img src="/favicon.svg" width="40" height="40" alt="" className="mb-3 d-lg-none" />
              <h1 className="h4 fw-semibold mb-1">{t(mode === 'login' ? 'login.signIn' : 'login.registerTitle')}</h1>
              <p className="text-body-secondary small mb-0">{t('app.tagline')}</p>
            </div>

            <ul className="nav nav-pills nav-fill mb-4">
              {['login', 'register'].map((m) => (
                <li className="nav-item" key={m}>
                  <button
                    type="button"
                    className={`nav-link ${mode === m ? 'active' : ''}`}
                    onClick={() => {
                      setMode(m)
                      setError(null)
                    }}
                  >
                    {t(m === 'login' ? 'login.signIn' : 'login.register')}
                  </button>
                </li>
              ))}
            </ul>

            <ErrorAlert error={error} />
            <form onSubmit={submit}>
              {mode === 'register' && (
                <div className="mb-3">
                  <label className="form-label" htmlFor="full_name">{t('login.fullName')}</label>
                  <input id="full_name" className="form-control" value={form.full_name} onChange={set('full_name')} required maxLength={100} />
                </div>
              )}
              <div className="mb-3">
                <label className="form-label" htmlFor="username">{t('login.username')}</label>
                <input
                  id="username"
                  className="form-control"
                  value={form.username}
                  onChange={set('username')}
                  required
                  autoFocus
                  autoComplete="username"
                  pattern={mode === 'register' ? '[A-Za-z0-9_.]{3,40}' : undefined}
                  title={mode === 'register' ? t('login.usernameRule') : undefined}
                />
              </div>
              <div className="mb-4">
                <label className="form-label" htmlFor="password">{t('login.password')}</label>
                <input
                  id="password"
                  type="password"
                  className="form-control"
                  value={form.password}
                  onChange={set('password')}
                  required
                  minLength={mode === 'register' ? 6 : undefined}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                />
              </div>
              <button className="btn btn-primary w-100" disabled={busy}>
                {busy && <span className="spinner-border spinner-border-sm me-2" />}
                {t(mode === 'login' ? 'login.signIn' : 'login.register')}
              </button>
            </form>

            {SHOW_DEMO && mode === 'login' && (
              <div className="demo-box mt-4 small">
                <div className="fw-semibold mb-1">
                  <i className="bi bi-info-circle me-1" />
                  {t('login.demo', { password: <code>{DEMO_PASSWORD}</code> })}
                </div>
                {DEMO_USERS.map(([u, desc]) => (
                  <button
                    key={u}
                    type="button"
                    className="btn btn-link btn-sm p-0 me-3"
                    onClick={() => setForm({ ...form, username: u, password: DEMO_PASSWORD })}
                    title={t(desc)}
                  >
                    {u}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="card-footer bg-transparent text-center small text-body-secondary py-3">
            <div className="fw-semibold">{t('app.course')}</div>
            <div>{TEAM.join(' · ')}</div>
          </div>
        </div>
      </main>
    </div>
  )
}
