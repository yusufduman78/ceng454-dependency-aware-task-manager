import { useState } from 'react'
import { useAuth } from '../auth.jsx'
import { ErrorAlert } from '../components/ui.jsx'

export default function LoginPage() {
  const { login, register } = useAuth()
  const [mode, setMode] = useState('login')
  const [form, setForm] = useState({ username: '', password: '', full_name: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      if (mode === 'login') await login(form.username, form.password)
      else await register(form)
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <div className="login-bg min-vh-100 d-flex align-items-center justify-content-center p-3">
      <div className="card shadow-lg border-0 login-card">
        <div className="card-body p-4 p-md-5">
          <div className="text-center mb-4">
            <img src="/favicon.svg" width="48" height="48" alt="" className="mb-2" />
            <h1 className="h4 fw-semibold mb-1">Task Manager</h1>
            <p className="text-body-secondary small mb-0">Dependency-aware project and task management</p>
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
                  {m === 'login' ? 'Sign in' : 'Create account'}
                </button>
              </li>
            ))}
          </ul>

          <ErrorAlert error={error} />
          <form onSubmit={submit}>
            {mode === 'register' && (
              <div className="mb-3">
                <label className="form-label" htmlFor="full_name">Full name</label>
                <input id="full_name" className="form-control" value={form.full_name} onChange={set('full_name')}
                  required maxLength={100} autoComplete="name" />
              </div>
            )}
            <div className="mb-3">
              <label className="form-label" htmlFor="username">Username</label>
              <input id="username" className="form-control" value={form.username} onChange={set('username')}
                required autoFocus autoComplete="username"
                pattern={mode === 'register' ? '[A-Za-z0-9_.]{3,40}' : undefined}
                title={mode === 'register' ? '3–40 letters, digits, dots or underscores' : undefined} />
            </div>
            <div className="mb-4">
              <label className="form-label" htmlFor="password">Password</label>
              <input id="password" type="password" className="form-control" value={form.password}
                onChange={set('password')} required maxLength={128}
                minLength={mode === 'register' ? 6 : undefined}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
              {mode === 'register' && <div className="form-text">At least 6 characters.</div>}
            </div>
            <button className="btn btn-primary w-100" disabled={busy}>
              {busy && <span className="spinner-border spinner-border-sm me-2" />}
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>
        </div>
        <div className="card-footer bg-transparent text-center small text-body-secondary py-3">
          CENG454 Database Applications
        </div>
      </div>
    </div>
  )
}
