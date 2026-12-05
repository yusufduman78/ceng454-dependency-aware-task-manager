import { Link, Outlet } from 'react-router-dom'
import { useAuth } from '../auth.jsx'

export default function Layout() {
  const { user, logout } = useAuth()
  return (
    <>
      <nav className="navbar navbar-dark app-navbar">
        <div className="container-xl gap-2">
          <Link to="/" className="navbar-brand d-flex align-items-center gap-2">
            <img src="/favicon.svg" width="26" height="26" alt="" />
            Task Manager
          </Link>
          <div className="d-flex align-items-center gap-3 text-white small">
            <span>
              <i className="bi bi-person-circle me-1" />
              {user.full_name}
              {user.role === 'admin' && <span className="badge text-bg-light ms-2">Admin</span>}
            </span>
            <button type="button" className="btn btn-sm btn-outline-light" onClick={logout}>
              Sign out
            </button>
          </div>
        </div>
      </nav>
      <main className="container-xl py-4">
        <Outlet />
      </main>
    </>
  )
}
