import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth.jsx'
import Layout from './components/Layout.jsx'
import { Spinner } from './components/ui.jsx'

const LoginPage = lazy(() => import('./pages/LoginPage.jsx'))
const ProjectsPage = lazy(() => import('./pages/ProjectsPage.jsx'))
const ProjectPage = lazy(() => import('./pages/ProjectPage.jsx'))
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'))

function RequireAuth({ children, admin = false }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner className="mt-5" />
  // Remember where the user was going so sign-in can return there.
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (admin && user.role !== 'admin') return <Navigate to="/" replace />
  return children
}

function LoginRoute() {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner className="mt-5" />
  if (user) {
    const from = location.state?.from
    return <Navigate to={from && from.startsWith('/') && !from.startsWith('/login') ? from : '/'} replace />
  }
  return <LoginPage />
}

export default function App() {
  return (
    <Suspense fallback={<Spinner className="mt-5" />}>
      <Routes>
        <Route path="/login" element={<LoginRoute />} />
        <Route
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route index element={<ProjectsPage />} />
          <Route path="projects/:projectId/*" element={<ProjectPage />} />
          <Route
            path="admin/*"
            element={
              <RequireAuth admin>
                <AdminPage />
              </RequireAuth>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  )
}
