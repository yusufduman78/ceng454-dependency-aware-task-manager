import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.jsx'
import { Avatar } from './ui.jsx'

export default function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  return (
    <div className="min-vh-100 d-flex flex-column">
      <nav className="navbar navbar-expand navbar-dark app-navbar">
        <div className="container-fluid px-4">
          <NavLink className="navbar-brand d-flex align-items-center gap-2" to="/">
            <img src="/favicon.svg" width="26" height="26" alt="" />
            <span className="fw-semibold">Task Manager</span>
          </NavLink>
          <ul className="navbar-nav me-auto">
            <li className="nav-item">
              <NavLink className="nav-link" to="/" end>
                <i className="bi bi-kanban me-1" /> Projects
              </NavLink>
            </li>
            {user.role === 'admin' && (
              <li className="nav-item">
                <NavLink className="nav-link" to="/admin">
                  <i className="bi bi-shield-lock me-1" /> Administration
                </NavLink>
              </li>
            )}
          </ul>
          <div className="d-flex align-items-center gap-3 text-white">
            <div className="d-flex align-items-center gap-2">
              <Avatar name={user.full_name} />
              <div className="lh-sm d-none d-md-block">
                <div className="small fw-semibold">{user.full_name}</div>
                <div className="small opacity-75">
                  @{user.username} · {user.role === 'admin' ? 'Administrator' : 'Regular user'}
                </div>
              </div>
            </div>
            <button
              className="btn btn-sm btn-outline-light"
              onClick={async () => {
                await logout()
                navigate('/login')
              }}
            >
              <i className="bi bi-box-arrow-right me-1" />
              Sign out
            </button>
          </div>
        </div>
      </nav>
      <main className="flex-grow-1 container-fluid px-4 py-4">
        <Outlet />
      </main>
    </div>
  )
}
