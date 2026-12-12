import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../auth.jsx'
import { useConfirm } from '../components/feedback.jsx'
import { DeadlineText, EmptyState, ErrorAlert, Modal, PriorityBadge, Spinner, StatusBadge, useTitle } from '../components/ui.jsx'
import { formatDate, plural } from '../lib/format.js'

function NewProjectModal({ onClose }) {
  const navigate = useNavigate()
  const [form, setForm] = useState({ name: '', description: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const confirm = useConfirm()

  async function closeSafely() {
    const dirty = form.name.trim() || form.description.trim()
    if (dirty && !(await confirm({ title: 'Discard this project?', body: 'The new project has not been created yet.', confirmLabel: 'Discard', danger: true }))) return
    onClose()
  }

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const p = await api.createProject(form)
      navigate(`/projects/${p.project_id}`)
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <Modal title="New project" onClose={closeSafely}>
      <form onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="mb-3">
          <label className="form-label" htmlFor="pname">Name</label>
          <input id="pname" className="form-control" autoFocus required maxLength={120}
            value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="mb-3">
          <label className="form-label" htmlFor="pdesc">Description</label>
          <textarea id="pdesc" className="form-control" rows={3} maxLength={5000}
            value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <p className="small text-body-secondary">You will be the owner of this project and can invite members afterwards.</p>
        <div className="d-flex justify-content-end gap-2">
          <button type="button" className="btn btn-light" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>Create project</button>
        </div>
      </form>
    </Modal>
  )
}

function MyTasks() {
  const [tasks, setTasks] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    api.myTasks().then(setTasks).catch(setError)
  }, [])

  const overdue = tasks?.filter((t) => t.is_overdue).length || 0
  const blocked = tasks?.filter((t) => t.is_blocked).length || 0
  return (
    <div className="card border-0 shadow-sm h-100">
      <div className="card-header bg-transparent d-flex align-items-center gap-2">
        <span className="fw-semibold"><i className="bi bi-person-check me-2" />My open tasks</span>
        {tasks && <span className="badge text-bg-light border">{tasks.length}</span>}
        {overdue > 0 && <span className="badge text-bg-danger ms-auto">{overdue} overdue</span>}
        {blocked > 0 && <span className={`badge text-bg-secondary ${overdue ? '' : 'ms-auto'}`}>{blocked} blocked</span>}
      </div>
      <ErrorAlert error={error} />
      {!tasks && !error && <Spinner />}
      {tasks && tasks.length === 0 && (
        <EmptyState icon="bi-emoji-sunglasses" title="Nothing assigned to you">Tasks assigned to you in any project appear here.</EmptyState>
      )}
      {tasks && tasks.length > 0 && (
        <ul className="list-group list-group-flush my-tasks">
          {tasks.map((t) => (
            <li key={t.task_id} className="list-group-item">
              <Link to={`/projects/${t.project_id}?task=${t.task_id}`} className="text-reset text-decoration-none d-block">
                <div className="d-flex justify-content-between gap-2">
                  <span className="fw-semibold">
                    {t.is_blocked && <i className="bi bi-lock-fill text-danger me-1" title="Blocked" />}
                    {t.title}
                  </span>
                  <PriorityBadge priority={t.priority} />
                </div>
                <div className="d-flex flex-wrap align-items-center column-gap-3 row-gap-1 small mt-1">
                  <StatusBadge status={t.status} />
                  <DeadlineText deadline={t.deadline} status={t.status} />
                  <span className="text-body-secondary text-truncate"><i className="bi bi-folder2 me-1" />{t.project_name}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function ProjectsPage() {
  const { user } = useAuth()
  const [projects, setProjects] = useState(null)
  const [error, setError] = useState(null)
  const [creating, setCreating] = useState(false)
  useTitle('Home')

  useEffect(() => {
    api.projects().then(setProjects).catch(setError)
  }, [])

  return (
    <>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4">
        <div>
          <h1 className="h3 mb-0">Welcome, {user.full_name.split(' ')[0]}</h1>
          <div className="text-body-secondary small">Your projects and the work assigned to you</div>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <i className="bi bi-plus-lg me-1" /> New project
        </button>
      </div>
      <div className="row g-4">
        <div className="col-12 col-xl-8 order-2 order-xl-1">
          <h2 className="h6 text-uppercase text-body-secondary fw-semibold mb-3">
            <i className="bi bi-folder2-open me-1" />Projects {projects && `(${projects.length})`}
          </h2>
          <ErrorAlert error={error} />
          {!projects && !error && <Spinner />}
          {projects && projects.length === 0 && (
            <EmptyState icon="bi-folder2-open" title="No projects yet">
              Create a project or ask a project owner to add you.
            </EmptyState>
          )}
          <div className="row g-3">
            {projects?.map((p) => {
              const pct = p.task_count ? Math.round((100 * p.done_count) / p.task_count) : 0
              return (
                <div className="col-12 col-md-6" key={p.project_id}>
                  <Link to={`/projects/${p.project_id}`} className="card project-card h-100 border-0 shadow-sm text-reset text-decoration-none">
                    <div className="card-body">
                      <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                        <h3 className="h5 mb-0">{p.name}</h3>
                        {p.owner_id === user.user_id
                          ? <span className="badge text-bg-primary-subtle text-primary-emphasis border border-primary-subtle">Owner</span>
                          : <span className="badge text-bg-light border text-body-secondary">Member</span>}
                      </div>
                      <p className="text-body-secondary small project-desc">{p.description || 'No description'}</p>
                      <div className="d-flex justify-content-between small mb-1">
                        <span className="text-body-secondary">Progress</span>
                        <span className="fw-semibold">{pct}%</span>
                      </div>
                      <div className="progress mb-3" style={{ height: 6 }} role="progressbar" aria-label="Progress"
                        aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                        <div className="progress-bar bg-success" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="d-flex flex-wrap gap-3 small text-body-secondary">
                        <span><i className="bi bi-check2-square me-1" />{p.done_count}/{p.task_count} done</span>
                        <span><i className="bi bi-people me-1" />{plural(p.member_count, 'member')}</span>
                        {p.overdue_count > 0 && (
                          <span className="text-danger"><i className="bi bi-alarm me-1" />{p.overdue_count} overdue</span>
                        )}
                      </div>
                    </div>
                    <div className="card-footer bg-transparent small text-body-tertiary">
                      Owner {p.owner_name} · created {formatDate(p.created_at)}
                    </div>
                  </Link>
                </div>
              )
            })}
          </div>
        </div>
        <div className="col-12 col-xl-4 order-1 order-xl-2">
          <MyTasks />
        </div>
      </div>
      {creating && <NewProjectModal onClose={() => setCreating(false)} />}
    </>
  )
}
