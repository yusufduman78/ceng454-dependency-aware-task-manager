import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { formatDate } from '../lib/format.js'
import { Avatar, ErrorAlert } from './ui.jsx'

export default function SettingsView({ project, reload }) {
  const navigate = useNavigate()
  const [error, setError] = useState(null)
  const [username, setUsername] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [form, setForm] = useState({ name: project.name, description: project.description })
  const [saved, setSaved] = useState(false)
  const owner = project.is_owner

  useEffect(() => {
    setForm({ name: project.name, description: project.description })
  }, [project.name, project.description])

  useEffect(() => {
    if (!owner || username.trim().length < 1) {
      setSuggestions([])
      return
    }
    const h = setTimeout(() => {
      api.searchUsers(username.trim()).then((users) => {
        const memberIds = new Set(project.members.map((m) => m.user_id))
        setSuggestions(users.filter((u) => !memberIds.has(u.user_id)).slice(0, 6))
      }).catch(() => setSuggestions([]))
    }, 200)
    return () => clearTimeout(h)
  }, [username, owner, project.members])

  async function run(fn) {
    setError(null)
    try {
      await fn()
      reload()
      return true
    } catch (err) {
      setError(err)
      return false
    }
  }

  async function addMember(name) {
    if (await run(() => api.addMember(project.project_id, name))) {
      setUsername('')
      setSuggestions([])
    }
  }

  async function deleteProject() {
    const typed = window.prompt(`This permanently deletes "${project.name}" with all of its tasks. Type the project name to confirm:`)
    if (typed === null) return
    if (typed.trim() !== project.name) {
      setError(new Error('The name did not match, so the project was not deleted.'))
      return
    }
    try {
      await api.deleteProject(project.project_id)
      navigate('/')
    } catch (err) {
      setError(err)
    }
  }

  return (
    <div className="row g-3">
      <div className="col-12"><ErrorAlert error={error} onClose={() => setError(null)} /></div>
      <div className="col-12 col-xl-7">
        <div className="card border-0 shadow-sm">
          <div className="card-header bg-transparent fw-semibold"><i className="bi bi-people me-2" />Members ({project.members.length})</div>
          <ul className="list-group list-group-flush">
            {project.members.map((m) => (
              <li key={m.user_id} className="list-group-item d-flex align-items-center gap-3">
                <Avatar name={m.full_name} size={34} />
                <div className="flex-grow-1">
                  <div className="fw-semibold">{m.full_name} {m.is_owner && <span className="badge text-bg-primary ms-1">Owner</span>}</div>
                  <div className="small text-body-secondary">@{m.username} · joined {formatDate(m.joined_at)} · {m.open_task_count} open task(s)</div>
                </div>
                {owner && !m.is_owner && (
                  <button className="btn btn-sm btn-outline-danger"
                    onClick={() => window.confirm(`Remove ${m.full_name} from the project? Their tasks become unassigned.`) &&
                      run(() => api.removeMember(project.project_id, m.user_id))}>
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
          {owner && (
            <div className="card-body border-top">
              <form className="position-relative" onSubmit={(e) => { e.preventDefault(); if (username.trim()) addMember(username.trim()) }}>
                <label className="form-label small" htmlFor="add-member">Add a member by username</label>
                <div className="input-group">
                  <input id="add-member" className="form-control" placeholder="e.g. carol" value={username}
                    onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
                  <button className="btn btn-primary" disabled={!username.trim()}><i className="bi bi-person-plus me-1" />Add</button>
                </div>
                {suggestions.length > 0 && (
                  <div className="list-group position-absolute w-100 shadow-sm z-3 mt-1">
                    {suggestions.map((u) => (
                      <button type="button" key={u.user_id} className="list-group-item list-group-item-action small" onClick={() => addMember(u.username)}>
                        <strong>{u.username}</strong> <span className="text-body-secondary">{u.full_name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </form>
            </div>
          )}
        </div>
      </div>

      <div className="col-12 col-xl-5">
        {owner ? (
          <>
            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-transparent fw-semibold"><i className="bi bi-gear me-2" />Project settings</div>
              <div className="card-body">
                <form onSubmit={async (e) => {
                  e.preventDefault()
                  if (await run(() => api.updateProject(project.project_id, form))) {
                    setSaved(true)
                    setTimeout(() => setSaved(false), 2000)
                  }
                }}>
                  <div className="mb-2">
                    <label className="form-label small" htmlFor="sname">Name</label>
                    <input id="sname" className="form-control" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  </div>
                  <div className="mb-3">
                    <label className="form-label small" htmlFor="sdesc">Description</label>
                    <textarea id="sdesc" className="form-control" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>
                  <button className="btn btn-primary btn-sm">Save</button>
                  {saved && <span className="text-success small ms-2"><i className="bi bi-check2" /> Saved</span>}
                </form>
              </div>
            </div>
            <div className="card border-danger-subtle shadow-sm">
              <div className="card-body">
                <div className="fw-semibold text-danger mb-1">Delete project</div>
                <p className="small text-body-secondary">Removes the project, its tasks, dependencies and history. This cannot be undone.</p>
                <button className="btn btn-sm btn-outline-danger" onClick={deleteProject}><i className="bi bi-trash me-1" />Delete project</button>
              </div>
            </div>
          </>
        ) : (
          <div className="alert alert-light border small">
            <i className="bi bi-info-circle me-1" />
            Only the project owner ({project.owner_name}) can change settings or manage membership.
          </div>
        )}
      </div>
    </div>
  )
}
