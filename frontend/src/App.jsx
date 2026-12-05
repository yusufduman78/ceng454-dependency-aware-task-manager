import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth.jsx'
import Layout from './components/Layout.jsx'
import { Spinner } from './components/ui.jsx'
import LoginPage from './pages/LoginPage.jsx'
import ProjectPage from './pages/ProjectPage.jsx'
import ProjectsPage from './pages/ProjectsPage.jsx'

function RequireAuth({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner className="mt-5" />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return children
}

function LoginRoute() {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner className="mt-5" />
  if (user) {
    const from = location.state?.from
    return <Navigate to={from?.startsWith('/') && !from.startsWith('/login') ? from : '/'} replace />
  }
  return <LoginPage />
}

export default function App() {
  return (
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
        <Route path="projects/:projectId" element={<ProjectPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
