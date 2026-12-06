import { useCallback, useEffect, useState } from 'react'
import { NavLink, Route, Routes, useParams, useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { ErrorAlert, Spinner } from '../components/ui.jsx'
import BoardView from '../components/BoardView.jsx'
import GraphView from '../components/GraphView.jsx'
import ReportsView from '../components/ReportsView.jsx'
import SettingsView from '../components/SettingsView.jsx'
import ActivityView from '../components/ActivityView.jsx'
import ArchiveView from '../components/ArchiveView.jsx'
import TaskModal from '../components/TaskModal.jsx'
import TaskFormModal from '../components/TaskFormModal.jsx'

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

  const reload = useCallback(() => setVersion((v) => v + 1), [])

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
    (id) => {
      const next = new URLSearchParams(searchParams)
      if (id) next.set('task', id)
      else next.delete('task')
      setSearchParams(next, { replace: !id })
    },
    [searchParams, setSearchParams],
  )

  if (error) return <ErrorAlert error={error} />
  if (!project) return <Spinner />

  const tabs = [
    ['', 'bi-kanban', 'Board'],
    ['graph', 'bi-diagram-3', 'Dependency graph'],
    ['reports', 'bi-bar-chart-line', 'Reports'],
    ['activity', 'bi-clock-history', 'Activity'],
    ['archive', 'bi-archive', 'Archive'],
    ['settings', 'bi-people', project.is_owner ? 'Members & settings' : 'Members'],
  ]
  const ctx = { project, graph, version, reload, openTask }

  return (
    <>
      <div className="d-flex flex-wrap align-items-start justify-content-between gap-3 mb-3">
        <div>
          <div className="small text-body-secondary mb-1">
            <NavLink to="/" className="text-reset text-decoration-none"><i className="bi bi-arrow-left me-1" />Projects</NavLink>
          </div>
          <h1 className="h3 mb-1">{project.name}</h1>
          {project.description && <div className="text-body-secondary small">{project.description}</div>}
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <i className="bi bi-plus-lg me-1" /> New task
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

      <Routes>
        <Route index element={<BoardView {...ctx} />} />
        <Route path="graph" element={<GraphView {...ctx} />} />
        <Route path="reports" element={<ReportsView {...ctx} />} />
        <Route path="activity" element={<ActivityView {...ctx} />} />
        <Route path="archive" element={<ArchiveView projectId={project.project_id} version={version} openTask={openTask} />} />
        <Route path="settings" element={<SettingsView {...ctx} onProjectChange={setProject} />} />
      </Routes>

      {creating && (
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
      )}
      {openTaskId && (
        <TaskModal
          key={`${projectId}:${openTaskId}`}
          taskId={Number(openTaskId)}
          project={project}
          graph={graph}
          onClose={() => openTask(null)}
          onChanged={reload}
          onOpenTask={openTask}
        />
      )}
    </>
  )
}
