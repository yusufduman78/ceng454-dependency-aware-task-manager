import { useCallback, useEffect, useState } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { api } from '../api.js'
import { useAuth } from '../auth.jsx'
import { useConfirm, useToast } from '../components/feedback.jsx'
import { Avatar, ErrorAlert, Modal, Spinner, useTitle } from '../components/ui.jsx'
import { StatCard } from '../components/StatCard.jsx'
import { useI18n } from '../i18n/index.jsx'
import { describeHistory, formatDate, formatDateTime, plural } from '../lib/format.js'

function Overview() {
  const { t: tr } = useI18n()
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
      <div className="col-6 col-xl-3"><StatCard label={tr('admin.users')} value={t.users} icon="bi-people" hint={plural(t.admins, 'administrator')} /></div>
      <div className="col-6 col-xl-3"><StatCard label={tr('admin.projects')} value={t.projects} icon="bi-folder2" tone="info" /></div>
      <div className="col-6 col-xl-3"><StatCard label={tr('common.tasks')} value={t.tasks} icon="bi-list-task" tone="success" hint={tr('admin.tasksHint', { done: t.done_tasks, links: t.dependencies })} /></div>
      <div className="col-6 col-xl-3"><StatCard label={tr('common.overdue')} value={t.overdue_tasks} icon="bi-exclamation-octagon" tone="danger" hint={tr('admin.blocked', { count: t.blocked_tasks })} /></div>
      <div className="col-12 col-xl-7">
        <div className="card border-0 shadow-sm h-100">
          <div className="card-header bg-transparent fw-semibold"><i className="bi bi-folder2 me-2" />{tr('admin.allProjects')}</div>
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0">
              <thead><tr><th>{tr('admin.project')}</th><th>{tr('common.owner')}</th><th className="text-end">{tr('admin.members')}</th><th className="text-end">{tr('common.tasks')}</th><th className="text-end">{tr('common.overdue')}</th><th style={{ width: '22%' }}>{tr('admin.done')}</th></tr></thead>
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
          <div className="card-header bg-transparent fw-semibold"><i className="bi bi-clock-history me-2" />{tr('admin.recent')}</div>
          <ul className="list-group list-group-flush small">
            {data.recent_activity.map((h) => (
              <li key={h.history_id} className="list-group-item">
                {tr(h.field_name === 'archived_at' ? 'activity.archived' : h.change_type === 'created' ? 'activity.created' : 'activity.changed', {
                  who: <strong>@{h.changed_by_username || tr('admin.unknown')}</strong>,
                  action: describeHistory(h),
                  task: <em>#{h.task_id} {h.task_title}</em>,
                })}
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
  const { t } = useI18n()
  const [users, setUsers] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(() => api.adminUsers().then(setUsers).catch(setError), [])
  useEffect(() => {
    load()
  }, [load])

  async function setRole(u, role) {
    const self = u.user_id === me.user_id
    const ok = await confirm({
      title: t('admin.changeRole'),
      body: self && role !== 'admin'
        ? t('admin.selfDemote')
        : t(role === 'admin' ? 'admin.makeAdmin' : 'admin.makeRegular', { name: <strong>{u.full_name}</strong> }),
      confirmLabel: t('admin.changeRole'),
      danger: role !== 'admin',
    })
    if (!ok) return
    setError(null)
    try {
      await api.setRole(u.user_id, role)
      toast(t(role === 'admin' ? 'admin.nowAdmin' : 'admin.nowRegular', { name: u.full_name }))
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
            <thead><tr><th>{t('admin.user')}</th><th>{t('admin.joined')}</th><th className="text-end">{t('admin.projects')}</th><th className="text-end">{t('admin.owned')}</th><th className="text-end">{t('admin.openTasks')}</th><th>{t('admin.role')}</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.user_id}>
                  <td><Avatar name={u.full_name} size={28} /> <span className="ms-1 fw-semibold">{u.full_name}</span> <span className="small text-body-secondary">@{u.username}</span></td>
                  <td className="small">{formatDate(u.created_at)}</td>
                  <td className="text-end">{u.projects}</td>
                  <td className="text-end">{u.owned_projects}</td>
                  <td className="text-end">{u.open_tasks}</td>
                  <td>
                    <select className="form-select form-select-sm w-auto" value={u.role} aria-label={t('admin.roleOf', { username: u.username })}
                      onChange={(e) => setRole(u, e.target.value)}>
                      <option value="regular">{t('role.regular')}</option>
                      <option value="admin">{t('role.admin')}</option>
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
  const { t } = useI18n()

  useEffect(() => {
    api.ddl().then(setItems).catch(setError)
  }, [])

  async function toggle(o) {
    setBusy(o.name)
    setError(null)
    try {
      setItems(await (o.exists ? api.ddlDrop(o.name) : api.ddlCreate(o.name)))
      toast(t(o.exists ? 'admin.dropped' : 'admin.createdObject', { kind: o.kind, name: o.name }))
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
  const groups = [['view', t('admin.views'), 'bi-table'], ['index', t('admin.indexes'), 'bi-lightning']]
  return (
    <>
      <p className="text-body-secondary small">
        {t('admin.ddlIntro', {
          statements: (
            <>
              <code>CREATE VIEW</code>, <code>DROP VIEW</code>, <code>CREATE INDEX</code> {t('admin.or')} <code>DROP INDEX</code>
            </>
          ),
        })}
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
                      <span className={`badge ${o.exists ? 'text-bg-success' : 'text-bg-secondary'}`}>{t(o.exists ? 'admin.exists' : 'admin.notCreated')}</span>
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
                        <button className="btn btn-sm btn-outline-secondary" onClick={() => open(o)}><i className="bi bi-eye me-1" />{t('admin.showRows')}</button>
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
          {preview.rows.length === 0 ? <div className="text-body-secondary">{t('admin.noRows')}</div> : (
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
  const { t } = useI18n()
  const tabs = [['', 'bi-speedometer2', t('admin.tabOverview')], ['users', 'bi-person-gear', t('admin.tabUsers')], ['ddl', 'bi-database-gear', t('admin.tabDdl')]]
  useTitle(t('admin.title'))
  return (
    <>
      <h1 className="h3 mb-1">{t('admin.title')}</h1>
      <div className="text-body-secondary small mb-3">{t('admin.subtitle')}</div>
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
