import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { formatDate, plural } from '../lib/format.js'
import { useConfirm, useToast } from './feedback.jsx'
import { Avatar, ErrorAlert } from './ui.jsx'

export default function SettingsView({ project, reload }) {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const toast = useToast()
  const [error, setError] = useState(null)
  const [newOwner, setNewOwner] = useState('')
  const [username, setUsername] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [form, setForm] = useState({ name: project.name, description: project.description })
  const [savedProject, setSavedProject] = useState(project)
  const owner = project.is_owner

  // When the project reloads with new values, reset the form to them
  // (state adjusted during render, as recommended over an effect).
  if (savedProject.name !== project.name || savedProject.description !== project.description) {
    setSavedProject(project)
    setForm({ name: project.name, description: project.description })
  }

  const query = owner ? username.trim() : ''
  useEffect(() => {
    if (!query) return
    let alive = true
    const h = setTimeout(() => {
      api.searchUsers(query).then((users) => {
        const memberIds = new Set(project.members.map((m) => m.user_id))
        if (alive) setSuggestions(users.filter((u) => !memberIds.has(u.user_id)).slice(0, 6))
      }).catch(() => alive && setSuggestions([]))
    }, 200)
    return () => {
      alive = false
      clearTimeout(h)
    }
  }, [query, project.members])
  const visibleSuggestions = query ? suggestions : []

  async function run(fn, message) {
    setError(null)
    try {
      await fn()
      reload()
      if (message) toast(message)
      return true
    } catch (err) {
      setError(err)
      return false
    }
  }

  async function addMember(name) {
    if (await run(() => api.addMember(project.project_id, name), `${name} added to the project`)) {
      setUsername('')
      setSuggestions([])
    }
  }

  async function deleteProject() {
    const ok = await confirm({
      title: 'Delete project',
      body: (
        <>
          This permanently deletes <strong>{project.name}</strong> with all of its tasks, dependencies and history.
        </>
      ),
      confirmLabel: 'Delete project',
      danger: true,
      requireText: project.name,
    })
    if (!ok) return
    try {
      await api.deleteProject(project.project_id)
      toast(`Project "${project.name}" deleted`)
      navigate('/')
    } catch (err) {
      setError(err)
    }
  }

  async function removeMember(m) {
    const ok = await confirm({
      title: 'Remove member',
      body: <>Remove <strong>{m.full_name}</strong> from the project? {m.open_task_count === 0 ? 'They have no open tasks.' : <>Their {plural(m.open_task_count, 'open task')} become{m.open_task_count === 1 ? 's' : ''} unassigned.</>}</>,
      confirmLabel: 'Remove',
      danger: true,
    })
    if (ok) run(() => api.removeMember(project.project_id, m.user_id), `${m.full_name} removed`)
  }

  async function transfer() {
    const target = project.members.find((m) => m.user_id === Number(newOwner))
    if (!target) return
    const ok = await confirm({
      title: 'Transfer ownership',
      body: <>Make <strong>{target.full_name}</strong> the owner of this project? You stay a member but can no longer change settings or membership.</>,
      confirmLabel: 'Transfer',
      danger: true,
    })
    if (ok && await run(() => api.transferOwner(project.project_id, target.user_id), `${target.full_name} is now the owner`)) {
      setNewOwner('')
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
                  <div className="small text-body-secondary">@{m.username} · joined {formatDate(m.joined_at)} · {plural(m.open_task_count, 'open task')}</div>
                </div>
                {owner && !m.is_owner && (
                  <button className="btn btn-sm btn-outline-danger" onClick={() => removeMember(m)}>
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
                {visibleSuggestions.length > 0 && (
                  <div className="list-group position-absolute w-100 shadow-sm z-3 mt-1">
                    {visibleSuggestions.map((u) => (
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
                  await run(() => api.updateProject(project.project_id, form), 'Project settings saved')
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
                </form>
              </div>
            </div>
            {project.members.length > 1 && (
              <div className="card border-0 shadow-sm mb-3">
                <div className="card-header bg-transparent fw-semibold"><i className="bi bi-person-badge me-2" />Transfer ownership</div>
                <div className="card-body">
                  <p className="small text-body-secondary">Give ownership to another member, for example before you leave the team.</p>
                  <div className="input-group input-group-sm">
                    <select className="form-select" value={newOwner} onChange={(e) => setNewOwner(e.target.value)} aria-label="New owner">
                      <option value="">Choose a member…</option>
                      {project.members.filter((m) => !m.is_owner).map((m) => (
                        <option key={m.user_id} value={m.user_id}>{m.full_name} (@{m.username})</option>
                      ))}
                    </select>
                    <button className="btn btn-outline-primary" disabled={!newOwner} onClick={transfer}>Transfer</button>
                  </div>
                </div>
              </div>
            )}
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
