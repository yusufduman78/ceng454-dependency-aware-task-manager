import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../auth.jsx'
import { EmptyState, ErrorAlert, Modal, Spinner } from '../components/ui.jsx'
import { formatDate, plural } from '../lib/format.js'

function NewProjectModal({ onClose }) {
  const navigate = useNavigate()
  const [form, setForm] = useState({ name: '', description: '' })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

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
    <Modal title="New project" onClose={onClose}>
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

export default function ProjectsPage() {
  const { user } = useAuth()
  const [projects, setProjects] = useState(null)
  const [error, setError] = useState(null)
  const [creating, setCreating] = useState(false)

  const load = useCallback(() => {
    api.projects().then(setProjects).catch(setError)
  }, [])
  useEffect(load, [load])

  return (
    <>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4">
        <div>
          <h1 className="h3 mb-0">Projects</h1>
          <div className="text-body-secondary small">Projects you are a member of</div>
        </div>
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <i className="bi bi-plus-lg me-1" /> New project
        </button>
      </div>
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
            <div className="col-12 col-md-6 col-xl-4" key={p.project_id}>
              <Link to={`/projects/${p.project_id}`} className="card project-card h-100 border-0 shadow-sm text-reset text-decoration-none">
                <div className="card-body">
                  <div className="d-flex justify-content-between align-items-start mb-2">
                    <h2 className="h5 mb-0">{p.name}</h2>
                    {p.owner_id === user.user_id && <span className="badge text-bg-light border">Owner</span>}
                  </div>
                  <p className="text-body-secondary small project-desc">{p.description || 'No description'}</p>
                  <div className="progress mb-2" style={{ height: 6 }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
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
      {creating && <NewProjectModal onClose={() => setCreating(false)} />}
    </>
  )
}
