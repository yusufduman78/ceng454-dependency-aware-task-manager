import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { NavLink, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { ErrorAlert, Spinner, useHotkey, useTitle } from '../components/ui.jsx'
import BoardView from '../components/BoardView.jsx'
import { useI18n } from '../i18n/index.jsx'

const GraphView = lazy(() => import('../components/GraphView.jsx'))
const ReportsView = lazy(() => import('../components/ReportsView.jsx'))
const SettingsView = lazy(() => import('../components/SettingsView.jsx'))
const ActivityView = lazy(() => import('../components/ActivityView.jsx'))
const ArchiveView = lazy(() => import('../components/ArchiveView.jsx'))
const TaskModal = lazy(() => import('../components/TaskModal.jsx'))
const TaskFormModal = lazy(() => import('../components/TaskFormModal.jsx'))

export default function ProjectPage() {
  const { projectId } = useParams()
  return <ProjectWorkspace key={projectId} projectId={projectId} />
}

function ProjectWorkspace({ projectId }) {
  const [project, setProject] = useState(null)
  const [graph, setGraph] = useState({ nodes: [], edges: [] })
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0) // bump to make child views reload
  const [creating, setCreating] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const openTaskId = searchParams.get('task')
  const openTaskTab = searchParams.get('tab')

  const { t } = useI18n()
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  useTitle(project?.name)
  useHotkey('n', () => project && setCreating(true))
  const { pathname } = useLocation()

  // Keep the current tab in view when the tab bar scrolls sideways on a phone.
  useEffect(() => {
    document.querySelector('.project-tabs .nav-link.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [pathname, project])

  useEffect(() => {
    let alive = true
    Promise.all([api.project(projectId), api.graph(projectId)])
      .then(([p, g]) => {
        if (!alive) return
        setProject(p)
        setGraph(g)
        setError(null)
      })
      .catch((e) => alive && setError(e))
    return () => {
      alive = false
    }
  }, [projectId, version])

  const openTask = useCallback(
    (id, tab = null) => {
      const next = new URLSearchParams(searchParams)
      if (id) {
        next.set('task', id)
        if (tab) next.set('tab', tab)
        else next.delete('tab')
      } else {
        next.delete('task')
        next.delete('tab')
      }
      setSearchParams(next, { replace: !id })
    },
    [searchParams, setSearchParams],
  )

  if (error) return <ErrorAlert error={error} />
  if (!project) return <Spinner />

  const tabs = [
    ['', 'bi-kanban', t('tab.board')],
    ['graph', 'bi-diagram-3', t('tab.graph')],
    ['reports', 'bi-bar-chart-line', t('tab.reports')],
    ['activity', 'bi-clock-history', t('tab.activity')],
    ['archive', 'bi-archive', t('tab.archive')],
    ['settings', 'bi-people', t(project.is_owner ? 'tab.settings' : 'tab.members')],
  ]
  const ctx = { project, graph, version, reload, openTask }

  return (
    <>
      <div className="d-flex flex-wrap align-items-start justify-content-between gap-3 mb-3">
        <div>
          <div className="small text-body-secondary mb-1">
            <NavLink to="/" className="text-reset text-decoration-none"><i className="bi bi-arrow-left me-1" />{t('project.back')}</NavLink>
          </div>
          <h1 className="h3 mb-1">{project.name}</h1>
          {project.description && <div className="text-body-secondary small">{project.description}</div>}
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)} title={t('project.newTaskHint')} aria-keyshortcuts="n">
          <i className="bi bi-plus-lg me-1" /> {t('project.newTask')}
        </button>
      </div>

      <ul className="nav nav-underline mb-4 flex-nowrap overflow-auto project-tabs">
        {tabs.map(([path, icon, label]) => (
          <li className="nav-item" key={path}>
            <NavLink end className="nav-link" to={`/projects/${projectId}${path ? `/${path}` : ''}`}>
              <i className={`bi ${icon} me-1`} aria-hidden="true" />
              {label}
            </NavLink>
          </li>
        ))}
      </ul>

      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route index element={<BoardView {...ctx} />} />
          <Route path="graph" element={<GraphView {...ctx} />} />
          <Route path="reports" element={<ReportsView {...ctx} />} />
          <Route path="activity" element={<ActivityView {...ctx} />} />
          <Route path="archive" element={<ArchiveView projectId={project.project_id} version={version} openTask={openTask} />} />
          <Route path="settings" element={<SettingsView {...ctx} onProjectChange={setProject} />} />
        </Routes>
      </Suspense>

      {creating && (
        <Suspense fallback={null}>
          <TaskFormModal
            project={project}
            tasks={graph.nodes}
            onClose={() => setCreating(false)}
            onSaved={(t) => {
              setCreating(false)
              reload()
              openTask(t.task_id)
            }}
          />
        </Suspense>
      )}
      {openTaskId && (
        <Suspense fallback={null}>
          <TaskModal
            key={`${projectId}:${openTaskId}:${openTaskTab || 'deps'}`}
            taskId={Number(openTaskId)}
            initialTab={openTaskTab || 'deps'}
            project={project}
            graph={graph}
            onClose={() => openTask(null)}
            onChanged={reload}
            onOpenTask={openTask}
          />
        </Suspense>
      )}
    </>
  )
}
