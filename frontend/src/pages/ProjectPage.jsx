import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../auth.jsx'
import { ErrorAlert, Modal, Spinner, formatDate } from '../components/ui.jsx'

function EditProjectModal({ project, onClose, onSaved }) {
  const [form, setForm] = useState({ name: project.name, description: project.description })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSaved(await api.updateProject(project.project_id, form))
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <Modal title="Edit project" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="mb-3">
          <label className="form-label" htmlFor="edit-name">Name</label>
          <input id="edit-name" className="form-control" autoFocus required maxLength={120}
            value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div className="mb-3">
          <label className="form-label" htmlFor="edit-description">Description</label>
          <textarea id="edit-description" className="form-control" rows={3}
            value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div className="d-flex justify-content-end gap-2">
          <button type="button" className="btn btn-light" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>Save</button>
        </div>
      </form>
    </Modal>
  )
}

// Remount on navigation so a new project starts with empty state.
export default function ProjectPage() {
  const { projectId } = useParams()
  return <ProjectView key={projectId} projectId={projectId} />
}

function ProjectView({ projectId }) {
  const { user } = useAuth()
  const [project, setProject] = useState(null)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    api.project(projectId).then(setProject).catch(setError)
  }, [projectId])

  const isOwner = project?.owner_id === user.user_id

  return (
    <>
      <nav aria-label="breadcrumb">
        <ol className="breadcrumb small">
          <li className="breadcrumb-item"><Link to="/">Projects</Link></li>
          <li className="breadcrumb-item active" aria-current="page">{project?.name ?? `#${projectId}`}</li>
        </ol>
      </nav>
      <ErrorAlert error={error} />
      {!project && !error && <Spinner />}
      {project && (
        <div className="card border-0 shadow-sm">
          <div className="card-body">
            <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
              <h1 className="h3 mb-0 text-break">{project.name}</h1>
              {isOwner && (
                <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setEditing(true)}>
                  <i className="bi bi-pencil me-1" /> Edit
                </button>
              )}
            </div>
            <p className="text-body-secondary" style={{ whiteSpace: 'pre-wrap' }}>
              {project.description || 'No description'}
            </p>
            <div className="small text-body-tertiary">
              {isOwner ? 'You own this project' : 'You are a member'} · created {formatDate(project.created_at)}
            </div>
          </div>
          <div className="card-footer bg-transparent small text-body-secondary">
            Tasks, members, and dependencies will appear here as those API slices land (#7, #8).
          </div>
        </div>
      )}
      {editing && (
        <EditProjectModal project={project} onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setProject(saved)
            setEditing(false)
          }} />
      )}
    </>
  )
}
