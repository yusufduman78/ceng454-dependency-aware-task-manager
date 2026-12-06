import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../auth.jsx'
import { useToast } from './feedback.jsx'
import { Avatar, ErrorAlert, Modal } from './ui.jsx'

function PasswordModal({ onClose }) {
  const toast = useToast()
  const [form, setForm] = useState({ current: '', next: '', repeat: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })

  async function submit(e) {
    e.preventDefault()
    if (form.next !== form.repeat) {
      setError(new Error('The new passwords do not match.'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await api.changePassword(form.current, form.next)
      toast('Password changed. Other sessions were signed out.')
      onClose()
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <Modal title="Change password" onClose={onClose} centered>
      <form onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="mb-3">
          <label className="form-label" htmlFor="pw-current">Current password</label>
          <input id="pw-current" type="password" className="form-control" required autoFocus autoComplete="current-password"
            value={form.current} onChange={set('current')} />
        </div>
        <div className="mb-3">
          <label className="form-label" htmlFor="pw-new">New password</label>
          <input id="pw-new" type="password" className="form-control" required minLength={6} autoComplete="new-password"
            value={form.next} onChange={set('next')} />
          <div className="form-text">At least 6 characters.</div>
        </div>
        <div className="mb-4">
          <label className="form-label" htmlFor="pw-repeat">Repeat new password</label>
          <input id="pw-repeat" type="password" className="form-control" required minLength={6} autoComplete="new-password"
            value={form.repeat} onChange={set('repeat')} />
        </div>
        <div className="d-flex justify-content-end gap-2">
          <button type="button" className="btn btn-light" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>Change password</button>
        </div>
      </form>
    </Modal>
  )
}

function AccountMenu() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [changing, setChanging] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  return (
    <div className="dropdown" ref={ref}>
      <button type="button" className="btn btn-link text-white text-decoration-none d-flex align-items-center gap-2 p-0"
        onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Account menu">
        <Avatar name={user.full_name} />
        <span className="lh-sm text-start d-none d-md-block">
          <span className="d-block small fw-semibold">{user.full_name}</span>
          <span className="d-block small opacity-75">
            @{user.username} · {user.role === 'admin' ? 'Administrator' : 'Regular user'}
          </span>
        </span>
        <i className="bi bi-chevron-down small" />
      </button>
      {open && (
        <ul className="dropdown-menu dropdown-menu-end show shadow" style={{ right: 0, left: 'auto' }}>
          <li className="dropdown-header d-md-none">{user.full_name} (@{user.username})</li>
          <li>
            <button type="button" className="dropdown-item" onClick={() => { setOpen(false); setChanging(true) }}>
              <i className="bi bi-key me-2" />Change password
            </button>
          </li>
          <li><hr className="dropdown-divider" /></li>
          <li>
            <button type="button" className="dropdown-item text-danger" onClick={async () => {
              await logout()
              navigate('/login')
            }}>
              <i className="bi bi-box-arrow-right me-2" />Sign out
            </button>
          </li>
        </ul>
      )}
      {changing && <PasswordModal onClose={() => setChanging(false)} />}
    </div>
  )
}

export default function Layout() {
  const { user } = useAuth()
  return (
    <div className="min-vh-100 d-flex flex-column">
      <nav className="navbar navbar-expand navbar-dark app-navbar sticky-top">
        <div className="container-fluid px-3 px-md-4">
          <NavLink className="navbar-brand d-flex align-items-center gap-2" to="/">
            <img src="/favicon.svg" width="26" height="26" alt="" />
            <span className="fw-semibold d-none d-sm-inline">Task Manager</span>
          </NavLink>
          <ul className="navbar-nav me-auto">
            <li className="nav-item">
              <NavLink className="nav-link" to="/" end>
                <i className="bi bi-house-door me-1" /><span className="d-none d-sm-inline">Home</span>
              </NavLink>
            </li>
            {user.role === 'admin' && (
              <li className="nav-item">
                <NavLink className="nav-link" to="/admin">
                  <i className="bi bi-shield-lock me-1" /><span className="d-none d-sm-inline">Administration</span>
                </NavLink>
              </li>
            )}
          </ul>
          <AccountMenu />
        </div>
      </nav>
      <main className="flex-grow-1 container-fluid px-3 px-md-4 py-4">
        <Outlet />
      </main>
      <footer className="text-center small text-body-tertiary py-3">
        CENG454 Database Applications · Dependency-Aware Project and Task Management System
      </footer>
    </div>
  )
}
