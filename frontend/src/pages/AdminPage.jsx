import { useCallback, useEffect, useState } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../auth.jsx'
import { useConfirm, useToast } from '../components/feedback.jsx'
import { Avatar, ErrorAlert, Modal, Spinner, useTitle } from '../components/ui.jsx'
import { StatCard } from '../components/StatCard.jsx'
import { describeHistory, formatDate, formatDateTime, plural } from '../lib/format.js'

function Overview() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    api.adminOverview().then(setData).catch(setError)
  }, [])
  if (error) return <ErrorAlert error={error} />
  if (!data) return <Spinner />
  const t = data.totals
  return (
    <div className="row g-3">
      <div className="col-6 col-xl-3"><StatCard label="Users" value={t.users} icon="bi-people" hint={plural(t.admins, 'administrator')} /></div>
      <div className="col-6 col-xl-3"><StatCard label="Projects" value={t.projects} icon="bi-folder2" tone="info" /></div>
      <div className="col-6 col-xl-3"><StatCard label="Tasks" value={t.tasks} icon="bi-list-task" tone="success" hint={`${t.done_tasks} done · ${t.dependencies} dependency links`} /></div>
      <div className="col-6 col-xl-3"><StatCard label="Overdue" value={t.overdue_tasks} icon="bi-exclamation-octagon" tone="danger" hint={`${t.blocked_tasks} blocked`} /></div>
      <div className="col-12 col-xl-7">
        <div className="card border-0 shadow-sm h-100">
          <div className="card-header bg-transparent fw-semibold"><i className="bi bi-folder2 me-2" />All projects</div>
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0">
              <thead><tr><th>Project</th><th>Owner</th><th className="text-end">Members</th><th className="text-end">Tasks</th><th className="text-end">Overdue</th><th style={{ width: '22%' }}>Done</th></tr></thead>
              <tbody>
                {data.projects.map((p) => (
                  <tr key={p.project_id}>
                    <td>{p.name}</td>
                    <td className="small">@{p.owner}</td>
                    <td className="text-end">{p.members}</td>
                    <td className="text-end">{p.tasks}</td>
                    <td className={`text-end ${p.overdue ? 'text-danger fw-semibold' : ''}`}>{p.overdue}</td>
                    <td>
                      <div className="d-flex align-items-center gap-2">
                        <div className="progress flex-grow-1" style={{ height: 8 }}><div className="progress-bar bg-success" style={{ width: `${p.percent_done}%` }} /></div>
                        <span className="small">{Number(p.percent_done)}%</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div className="col-12 col-xl-5">
        <div className="card border-0 shadow-sm h-100">
          <div className="card-header bg-transparent fw-semibold"><i className="bi bi-clock-history me-2" />Recent task activity</div>
          <ul className="list-group list-group-flush small">
            {data.recent_activity.map((h) => (
              <li key={h.history_id} className="list-group-item">
                <strong>@{h.changed_by_username || 'unknown'}</strong>{' '}
                {h.change_type === 'created' ? 'created' : `${describeHistory(h)} on`} <em>#{h.task_id} {h.task_title}</em>
                <div className="text-body-tertiary">{h.project_name} · {formatDateTime(h.changed_at)}</div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}

function Users() {
  const { user: me, refresh } = useAuth()
  const confirm = useConfirm()
  const toast = useToast()
  const [users, setUsers] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(() => api.adminUsers().then(setUsers).catch(setError), [])
  useEffect(() => {
    load()
  }, [load])

  async function setRole(u, role) {
    const self = u.user_id === me.user_id
    const ok = await confirm({
      title: 'Change role',
      body: self && role !== 'admin'
        ? 'You are removing your own administrator role. You will lose access to this page.'
        : <>Make <strong>{u.full_name}</strong> {role === 'admin' ? 'an administrator' : 'a regular user'}?</>,
      confirmLabel: 'Change role',
      danger: role !== 'admin',
    })
    if (!ok) return
    setError(null)
    try {
      await api.setRole(u.user_id, role)
      toast(`${u.full_name} is now ${role === 'admin' ? 'an administrator' : 'a regular user'}`)
      if (self) await refresh()
      load()
    } catch (err) {
      setError(err)
    }
  }

  if (!users) return error ? <ErrorAlert error={error} /> : <Spinner />
  return (
    <>
      <ErrorAlert error={error} onClose={() => setError(null)} />
      <div className="card border-0 shadow-sm">
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead><tr><th>User</th><th>Joined</th><th className="text-end">Projects</th><th className="text-end">Owned</th><th className="text-end">Open tasks</th><th>Role</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.user_id}>
                  <td><Avatar name={u.full_name} size={28} /> <span className="ms-1 fw-semibold">{u.full_name}</span> <span className="small text-body-secondary">@{u.username}</span></td>
                  <td className="small">{formatDate(u.created_at)}</td>
                  <td className="text-end">{u.projects}</td>
                  <td className="text-end">{u.owned_projects}</td>
                  <td className="text-end">{u.open_tasks}</td>
                  <td>
                    <select className="form-select form-select-sm w-auto" value={u.role} aria-label={`Role of ${u.username}`}
                      onChange={(e) => setRole(u, e.target.value)}>
                      <option value="regular">Regular user</option>
                      <option value="admin">Administrator</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

function Ddl() {
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(null)
  const [preview, setPreview] = useState(null)
  const toast = useToast()

  useEffect(() => {
    api.ddl().then(setItems).catch(setError)
  }, [])

  async function toggle(o) {
    setBusy(o.name)
    setError(null)
    try {
      setItems(await (o.exists ? api.ddlDrop(o.name) : api.ddlCreate(o.name)))
      toast(`${o.exists ? 'Dropped' : 'Created'} ${o.kind} ${o.name}`)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(null)
    }
  }

  async function open(o) {
    setError(null)
    try {
      setPreview(await api.viewRows(o.name))
    } catch (err) {
      setError(err)
    }
  }

  if (!items) return error ? <ErrorAlert error={error} /> : <Spinner />
  const groups = [['view', 'Reporting views', 'bi-table'], ['index', 'Indexes', 'bi-lightning']]
  return (
    <>
      <p className="text-body-secondary small">
        Predefined, reviewed SQL statements. Creating or dropping them runs <code>CREATE VIEW</code>, <code>DROP VIEW</code>,{' '}
        <code>CREATE INDEX</code> or <code>DROP INDEX</code> on the database; pgAudit records each statement in the database log.
      </p>
      <ErrorAlert error={error} onClose={() => setError(null)} />
      {groups.map(([kind, title, icon]) => (
        <div key={kind} className="mb-4">
          <h2 className="h6 text-uppercase text-body-secondary fw-semibold"><i className={`bi ${icon} me-1`} />{title}</h2>
          <div className="row g-3">
            {items.filter((o) => o.kind === kind).map((o) => (
              <div className="col-12 col-xl-6" key={o.name}>
                <div className="card border-0 shadow-sm h-100">
                  <div className="card-body">
                    <div className="d-flex justify-content-between align-items-start gap-2">
                      <div>
                        <div className="fw-semibold">{o.title}</div>
                        <code className="small">{o.name}</code>
                      </div>
                      <span className={`badge ${o.exists ? 'text-bg-success' : 'text-bg-secondary'}`}>{o.exists ? 'Exists' : 'Not created'}</span>
                    </div>
                    <p className="small text-body-secondary my-2">{o.description}</p>
                    <details className="small mb-2">
                      <summary className="text-body-secondary">SQL</summary>
                      <pre className="sql-pre mt-2 mb-0">{o.sql}</pre>
                    </details>
                    <div className="d-flex gap-2">
                      <button className={`btn btn-sm ${o.exists ? 'btn-outline-danger' : 'btn-primary'}`} disabled={busy === o.name} onClick={() => toggle(o)}>
                        {busy === o.name && <span className="spinner-border spinner-border-sm me-1" />}
                        {o.exists ? `DROP ${kind.toUpperCase()}` : `CREATE ${kind.toUpperCase()}`}
                      </button>
                      {kind === 'view' && o.exists && (
                        <button className="btn btn-sm btn-outline-secondary" onClick={() => open(o)}><i className="bi bi-eye me-1" />Show rows</button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      {preview && (
        <Modal title={<code>{preview.name}</code>} onClose={() => setPreview(null)} size="modal-xl">
          {preview.rows.length === 0 ? <div className="text-body-secondary">The view returned no rows.</div> : (
            <div className="table-responsive">
              <table className="table table-sm table-striped small mb-0">
                <thead><tr>{preview.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>
                  {preview.rows.map((r, i) => (
                    <tr key={i}>{preview.columns.map((c) => <td key={c}>{r[c] === null ? '—' : String(r[c])}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}

export default function AdminPage() {
  const tabs = [['', 'bi-speedometer2', 'Overview'], ['users', 'bi-person-gear', 'Users & roles'], ['ddl', 'bi-database-gear', 'Views & indexes']]
  useTitle('Administration')
  return (
    <>
      <h1 className="h3 mb-1">Administration</h1>
      <div className="text-body-secondary small mb-3">System-wide reports, application roles and predefined database objects</div>
      <ul className="nav nav-underline mb-4">
        {tabs.map(([path, icon, label]) => (
          <li className="nav-item" key={path}>
            <NavLink end className="nav-link" to={`/admin${path ? `/${path}` : ''}`}><i className={`bi ${icon} me-1`} />{label}</NavLink>
          </li>
        ))}
      </ul>
      <Routes>
        <Route index element={<Overview />} />
        <Route path="users" element={<Users />} />
        <Route path="ddl" element={<Ddl />} />
      </Routes>
    </>
  )
}
