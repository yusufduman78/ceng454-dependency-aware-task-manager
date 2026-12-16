import { useState } from 'react'
import { useAuth } from '../auth.jsx'
import { ErrorAlert, useTitle } from '../components/ui.jsx'
import { LanguageSwitch, useI18n } from '../i18n/index.jsx'

const DEMO_PASSWORD = '1234'
// Demo data is opt-in, so production builds list the accounts only when asked to.
const SHOW_DEMO = import.meta.env.DEV || import.meta.env.VITE_DEMO_ACCOUNTS === 'true'
const TEAM = ['Ahmet Emir Coşkun', 'İshak Bedir Yorgancı', 'Yusuf Duman']

const DEMO_USERS = [
  ['aec', 'login.demoOwner'],
  ['bob', 'common.member'],
  ['admin', 'role.admin'],
]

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
    <div className="login-bg min-vh-100 d-flex align-items-center justify-content-center p-3">
      <div className="card shadow-lg border-0 login-card">
        <div className="card-body p-4 p-md-5">
          <div className="d-flex justify-content-end mb-2">
            <LanguageSwitch variant="secondary" />
          </div>
          <div className="text-center mb-4">
            <img src="/favicon.svg" width="48" height="48" alt="" className="mb-2" />
            <h1 className="h4 fw-semibold mb-1">{t('app.name')}</h1>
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
    </div>
  )
}
