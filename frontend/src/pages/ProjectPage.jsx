import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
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

function DeleteProjectModal({ project, onClose }) {
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.deleteProject(project.project_id)
      navigate('/', { replace: true })
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <Modal title="Delete project" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorAlert error={error} />
        <p>
          This permanently deletes <strong>{project.name}</strong> with its tasks, dependencies, history, and
          memberships. It cannot be undone.
        </p>
        <label className="form-label" htmlFor="delete-confirm">Type the project name to confirm</label>
        <input id="delete-confirm" className="form-control mb-3" autoFocus autoComplete="off"
          value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        <div className="d-flex justify-content-end gap-2">
          <button type="button" className="btn btn-light" onClick={onClose}>Cancel</button>
          <button className="btn btn-danger" disabled={busy || confirm !== project.name}>Delete project</button>
        </div>
      </form>
    </Modal>
  )
}

function MembersPanel({ projectId, isOwner }) {
  const [members, setMembers] = useState(null)
  const [error, setError] = useState(null)
  const [username, setUsername] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.members(projectId).then(setMembers).catch(setError)
  }, [projectId])

  async function add(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const member = await api.addMember(projectId, username.trim())
      setMembers((list) => [...list, member])
      setUsername('')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function remove(member) {
    if (!window.confirm(`Remove ${member.username} from this project? Their task assignments here are cleared.`)) return
    setError(null)
    try {
      await api.removeMember(projectId, member.user_id)
      setMembers((list) => list.filter((m) => m.user_id !== member.user_id))
    } catch (err) {
      setError(err)
    }
  }

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-header bg-transparent fw-semibold">
        <i className="bi bi-people me-2" />Members {members && <span className="badge text-bg-light border ms-1">{members.length}</span>}
      </div>
      <div className="card-body">
        <ErrorAlert error={error} />
        {!members && !error && <Spinner />}
        {members && (
          <ul className="list-group list-group-flush mb-3">
            {members.map((m) => (
              <li key={m.user_id} className="list-group-item d-flex align-items-center gap-2 px-0">
                <div className="flex-grow-1 text-break">
                  <div className="fw-semibold">{m.full_name}</div>
                  <div className="small text-body-secondary">@{m.username}</div>
                </div>
                {m.is_owner && <span className="badge text-bg-light border">Owner</span>}
                {isOwner && !m.is_owner && (
                  <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => remove(m)}
                    aria-label={`Remove ${m.username}`}>
                    <i className="bi bi-person-dash" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {isOwner && (
          <form className="d-flex gap-2" onSubmit={add}>
            <label className="visually-hidden" htmlFor="member-username">Username</label>
            <input id="member-username" className="form-control" placeholder="Add by username" required
              pattern="[A-Za-z0-9_.]{3,40}" title="3–40 letters, digits, dots or underscores"
              value={username} onChange={(e) => setUsername(e.target.value)} />
            <button className="btn btn-primary text-nowrap" disabled={busy}>Add</button>
          </form>
        )}
      </div>
    </div>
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
  const [deleting, setDeleting] = useState(false)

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
        <div className="row g-4">
          <div className="col-12 col-lg-8">
            <div className="card border-0 shadow-sm">
              <div className="card-body">
                <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                  <h1 className="h3 mb-0 text-break">{project.name}</h1>
                  {isOwner && (
                    <div className="d-flex gap-2">
                      <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setEditing(true)}>
                        <i className="bi bi-pencil me-1" /> Edit
                      </button>
                      <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => setDeleting(true)}>
                        <i className="bi bi-trash me-1" /> Delete
                      </button>
                    </div>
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
                Tasks and dependencies will appear here as those API slices land (#7, #8).
              </div>
            </div>
          </div>
          <div className="col-12 col-lg-4">
            <MembersPanel projectId={project.project_id} isOwner={isOwner} />
          </div>
        </div>
      )}
      {deleting && <DeleteProjectModal project={project} onClose={() => setDeleting(false)} />}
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
