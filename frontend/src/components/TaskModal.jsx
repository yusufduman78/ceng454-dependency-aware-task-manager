import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api.js'
import { describeHistory, formatDate, formatDateTime, PRIORITIES, STATUSES } from '../lib/format.js'
import { downstream, formatUnblockedToast, newlyUnblockedTasks } from '../lib/graph.js'
import { t as translateNow, useI18n } from '../i18n/index.jsx'
import { useConfirm, useToast } from './feedback.jsx'
import { Avatar, DeadlineText, ErrorAlert, Modal, PriorityBadge, Spinner, StatusBadge } from './ui.jsx'

function TaskLink({ task, onOpen, children }) {
  return (
    <li className="list-group-item d-flex align-items-center gap-2 py-2">
      <i className={`bi ${task.status === 'done' ? 'bi-check-circle-fill text-success' : task.is_blocked ? 'bi-lock-fill text-danger' : 'bi-circle text-body-tertiary'}`} />
      <button type="button" className="btn btn-link p-0 text-start text-decoration-none flex-grow-1" onClick={() => onOpen(task.task_id)}>
        <span className="text-body-tertiary small me-1">#{task.task_id}</span>
        {task.title}
      </button>
      <StatusBadge status={task.status} />
      {children}
    </li>
  )
}

function ImpactPanel({ task, autoRun = false, onOpenTask }) {
  const initialDelay = Math.max(task.days_overdue || 0, 3)
  const [delay, setDelay] = useState(initialDelay)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(autoRun)
  const { t } = useI18n()

  useEffect(() => {
    if (!autoRun) return
    let alive = true
    api
      .impact(task.task_id, initialDelay)
      .then((res) => alive && setResult(res))
      .catch((err) => alive && setError(err))
      .finally(() => alive && setBusy(false))
    return () => {
      alive = false
    }
  }, [autoRun, task.task_id, initialDelay])

  async function run(e) {
    e?.preventDefault()
    setBusy(true)
    setError(null)
    try {
      setResult(await api.impact(task.task_id, delay))
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const missed = result?.affected.filter((a) => a.misses_deadline) || []
  const delayed = result?.affected.filter((a) => a.additional_delay_days > 0) || []
  return (
    <div>
      <p className="small text-body-secondary mb-2">
        {t('impact.intro')}
      </p>
      <form className="d-flex align-items-center gap-2 mb-3" onSubmit={run}>
        <label htmlFor="delay" className="small text-nowrap">
          {t('impact.ifFinishes')}{!task.deadline && t('impact.noDeadline')}
        </label>
        <input id="delay" type="number" min={0} max={365} className="form-control form-control-sm" style={{ width: 80 }}
          value={delay} onChange={(e) => setDelay(Number(e.target.value))} />
        <span className="small text-nowrap">{t('impact.daysLate')}</span>
        <button className="btn btn-sm btn-outline-primary" disabled={busy}>
          <i className="bi bi-lightning-charge me-1" />{t('impact.analyze')}
        </button>
      </form>
      <ErrorAlert error={error} />
      {result && result.affected.length === 0 && (
        <div className="alert alert-success py-2 small mb-0"><i className="bi bi-check2-circle me-1" />{t('impact.none')}</div>
      )}
      {result && result.affected.length > 0 && (
        <>
          <div className={`alert py-2 small ${missed.length ? 'alert-warning' : 'alert-info'}`}>
            {t('impact.summary', { total: result.affected.length, delayed: delayed.length, missed: missed.length })}
          </div>
          <div className="table-responsive">
            <table className="table table-sm align-middle small mb-0">
              <thead>
                <tr><th>{t('common.task')}</th><th>{t('impact.depth')}</th><th>{t('common.deadline')}</th><th>{t('impact.baseline')}</th><th>{t('impact.projected')}</th><th>{t('impact.added')}</th><th>{t('impact.past')}</th></tr>
              </thead>
              <tbody>
                {result.affected.map((a) => (
                  <tr key={a.task_id} className={a.misses_deadline ? 'table-danger' : ''}>
                    <td>
                      <button type="button" className="btn btn-link btn-sm p-0 text-start text-decoration-none" onClick={() => onOpenTask?.(a.task_id)}>
                        <span className="text-body-tertiary">#{a.task_id}</span> {a.title}
                      </button>
                    </td>
                    <td>{a.depth}</td>
                    <td>{formatDate(a.deadline)}</td>
                    <td>{formatDate(a.baseline_finish)}</td>
                    <td>{formatDate(a.projected_finish)}</td>
                    <td>{t('common.days', { n: a.additional_delay_days })}</td>
                    <td>{a.slip_days === null ? '—' : a.slip_days > 0 ? <strong className="text-danger">+{t('common.days', { n: a.slip_days })}</strong> : <span className="text-success">{t('impact.onTime')}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

const formFromTask = (t) => ({
  title: t.title,
  description: t.description,
  priority: t.priority,
  assignee_id: t.assignee_id == null ? '' : String(t.assignee_id),
  deadline: t.deadline ?? '',
  estimated_days: String(t.estimated_days),
})

function ChainList({ items, onOpen, empty }) {
  const { t } = useI18n()
  if (items.length === 0) return <div className="small text-body-tertiary">{empty}</div>
  return (
    <div className="d-flex flex-wrap gap-1">
      {items.map((item) => (
        <button key={item.task_id} type="button" onClick={() => onOpen(item.task_id)}
          className={`btn btn-sm chain-chip ${item.status === 'done' ? 'btn-outline-success' : 'btn-outline-secondary'}`}
          title={t('task.stepsAway', { count: item.depth })}>
          #{item.task_id} {item.title}
          <span className="badge text-bg-light ms-1">{item.depth}</span>
        </button>
      ))}
    </div>
  )
}

export default function TaskModal({ taskId, initialTab = 'deps', project, graph, onClose, onChanged, onOpenTask }) {
  const confirm = useConfirm()
  const toast = useToast()
  const { t } = useI18n()
  const [task, setTask] = useState(null)
  const [form, setForm] = useState(null)
  const [baseline, setBaseline] = useState(null)
  const [error, setError] = useState(null)
  const [tab, setTab] = useState(['deps', 'impact', 'history'].includes(initialTab) ? initialTab : 'deps')
  const [newPrereq, setNewPrereq] = useState('')
  const [replacePrereq, setReplacePrereq] = useState(null)
  const [busy, setBusy] = useState(false)

  // Reloading after a status or dependency change keeps unsaved edits in the form.
  const load = useCallback(
    (resetForm = true) =>
      api.task(taskId).then((loaded) => {
        if (loaded.project_id !== project.project_id) throw new Error(translateNow('error.wrongProject'))
        setTask(loaded)
        if (resetForm) {
          const initial = formFromTask(loaded)
          setBaseline(initial)
          setForm(initial)
        }
      }),
    [taskId, project.project_id],
  )

  useEffect(() => {
    load().catch(setError)
  }, [load])

  // This task and everything downstream of it would close a cycle as a prerequisite.
  const forbidden = useMemo(() => {
    const s = downstream(taskId, graph.edges)
    s.add(taskId)
    return s
  }, [taskId, graph.edges])

  const edited = form ? Object.keys(form).filter((key) => form[key] !== baseline[key]) : []
  const dirty = edited.length > 0

  async function act(fn, { message, resetForm = false } = {}) {
    setError(null)
    setBusy(true)
    try {
      await fn()
      await load(resetForm)
      onChanged()
      if (message) toast(message)
      return true
    } catch (err) {
      setError(err)
      return false
    } finally {
      setBusy(false)
    }
  }

  function save(e) {
    e.preventDefault()
    const values = {
      ...form,
      assignee_id: form.assignee_id === '' ? null : Number(form.assignee_id),
      deadline: form.deadline || null,
      estimated_days: Number(form.estimated_days),
    }
    const changes = Object.fromEntries(edited.map((key) => [key, values[key]]))
    act(() => api.updateTask(taskId, changes), { message: t('task.saved'), resetForm: true })
  }

  async function requestClose() {
    if (dirty && !(await confirm({
      title: t('task.discardTitle'),
      body: t('task.discardBody'),
      confirmLabel: t('common.discard'),
      danger: true,
    }))) return
    onClose()
  }

  async function archive() {
    const ok = await confirm({
      title: t('task.archiveTitle'),
      body: (
        <>
          {t('task.archiveBody', { task: <strong>#{task.task_id} {task.title}</strong> })}
          {dirty && t('task.archiveDiscard')}
        </>
      ),
      confirmLabel: t('task.archiveTitle'),
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      await api.archiveTask(taskId)
      toast(t('task.archived', { id: taskId }))
      onChanged()
      onClose()
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const existing = new Set(task?.prerequisites.map((p) => p.task_id))
  const started = task && task.status !== 'todo'
  const candidates = graph.nodes
    .filter((n) => !existing.has(n.task_id) && n.task_id !== taskId)
    .map((n) => ({
      ...n,
      reason: forbidden.has(n.task_id)
        ? t('task.reasonDepends')
        : started && n.status !== 'done'
          ? t('task.reasonStarted')
          : null,
    }))

  return (
    <Modal
      title={task ? <span><span className="text-body-tertiary me-2">#{task.task_id}</span>{task.title}</span> : t('task.dialog')}
      onClose={requestClose}
      size="modal-xl"
    >
      <ErrorAlert
        error={error}
        onClose={() => setError(null)}
        cycleHref={task ? (ids) => `/projects/${task.project_id}/graph?cycle=${ids.join(',')}` : undefined}
      />
      {!task ? (
        !error && <Spinner />
      ) : (
        <div className="row g-4">
          <div className="col-lg-5">
            <div className="d-flex flex-wrap gap-2 align-items-center mb-3">
              <StatusBadge status={task.status} />
              <PriorityBadge priority={task.priority} />
              <DeadlineText deadline={task.deadline} status={task.status} className="small" />
              {task.assignee_name && (
                <span className="small text-body-secondary d-flex align-items-center gap-1">
                  <Avatar name={task.assignee_name} size={20} />{task.assignee_name}
                </span>
              )}
            </div>
            {task.archived_at && (
              <div className="alert alert-secondary py-2 small">
                <i className="bi bi-archive me-1" aria-hidden="true" />
                {t('task.archivedAt', { date: <time dateTime={task.archived_at}>{formatDateTime(task.archived_at)}</time> })}
              </div>
            )}
            {task.is_blocked && (
              <div className="alert alert-danger py-2 small">
                <i className="bi bi-lock-fill me-1" />
                {t('task.blocked', { count: task.open_prerequisite_count })}
              </div>
            )}
            <div className="btn-group w-100 mb-3" role="group" aria-label={t('task.changeStatus')}>
              {STATUSES.map((s) => (
                <button key={s.value} type="button"
                  className={`btn btn-sm ${task.status === s.value ? `btn-${s.color}` : `btn-outline-${s.color}`}`}
                  disabled={busy || task.status === s.value || (task.is_blocked && s.value !== 'todo')}
                  onClick={() => {
                    const unblocked = s.value === 'done' ? newlyUnblockedTasks(taskId, graph) : []
                    const message = formatUnblockedToast(t('task.movedTo', { status: s.label }), unblocked)
                    act(() => api.updateTask(taskId, { status: s.value }), { message })
                  }}>
                  <i className={`bi ${s.icon} me-1`} />{s.label}
                </button>
              ))}
            </div>
            <form onSubmit={save}>
              <div className="mb-2">
                <label className="form-label small mb-1" htmlFor="et">{t('common.title')}</label>
                <input id="et" className="form-control form-control-sm" required maxLength={200} value={form.title} onChange={set('title')} />
              </div>
              <div className="mb-2">
                <label className="form-label small mb-1" htmlFor="ed">{t('common.description')}</label>
                <textarea id="ed" className="form-control form-control-sm" rows={3} maxLength={10000} value={form.description} onChange={set('description')} />
              </div>
              <div className="row g-2 mb-3">
                <div className="col-6">
                  <label className="form-label small mb-1" htmlFor="ep">{t('common.priority')}</label>
                  <select id="ep" className="form-select form-select-sm" value={form.priority} onChange={set('priority')}>
                    {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1" htmlFor="ea">{t('common.assignee')}</label>
                  <select id="ea" className="form-select form-select-sm" value={form.assignee_id} onChange={set('assignee_id')}>
                    <option value="">{t('common.unassigned')}</option>
                    {project.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
                  </select>
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1" htmlFor="edl">{t('common.deadline')}</label>
                  <input id="edl" type="date" className="form-control form-control-sm" value={form.deadline} onChange={set('deadline')} />
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1" htmlFor="ee">{t('common.estimateDays')}</label>
                  <input id="ee" type="number" min={1} max={365} required className="form-control form-control-sm" value={form.estimated_days} onChange={set('estimated_days')} />
                </div>
              </div>
              <div className="d-flex justify-content-between align-items-center gap-2">
                {!task.archived_at && (
                  <button type="button" className="btn btn-sm btn-outline-secondary" onClick={archive} disabled={busy}>
                    <i className="bi bi-archive me-1" aria-hidden="true" />{t('task.archiveTitle')}
                  </button>
                )}
                <div className="d-flex align-items-center gap-2 ms-auto">
                  {dirty && (
                    <>
                      <span className="small text-warning-emphasis">{t('task.unsaved')}</span>
                      <button type="button" className="btn btn-sm btn-light" onClick={() => setForm(baseline)}>{t('common.reset')}</button>
                    </>
                  )}
                  <button className="btn btn-sm btn-primary" disabled={busy || !dirty}>
                    <i className="bi bi-check2 me-1" />{t('common.save')}
                  </button>
                </div>
              </div>
            </form>
            <div className="small text-body-tertiary mt-3">
              {t('task.created', { created: formatDateTime(task.created_at), updated: formatDateTime(task.updated_at) })}
              {task.completed_at && t('task.completed', { date: formatDateTime(task.completed_at) })}
            </div>
          </div>

          <div className="col-lg-7">
            <ul className="nav nav-tabs mb-3">
              {[
                ['deps', 'bi-diagram-3', t('task.tabDeps')],
                ['impact', 'bi-lightning-charge', t('task.tabImpact')],
                ['history', 'bi-clock-history', t('task.tabHistory', { count: task.history.length })],
              ].map(([k, icon, label]) => (
                <li className="nav-item" key={k}>
                  <button type="button" className={`nav-link ${tab === k ? 'active' : ''}`} aria-pressed={tab === k} onClick={() => setTab(k)}>
                    <i className={`bi ${icon} me-1`} aria-hidden="true" />{label}
                  </button>
                </li>
              ))}
            </ul>

            {tab === 'deps' && (
              <>
                <h6 className="small text-uppercase text-body-secondary fw-semibold">{t('task.prerequisites', { count: task.prerequisites.length })}</h6>
                <ul className="list-group list-group-flush mb-2">
                  {task.prerequisites.map((p) => (
                    <TaskLink key={p.task_id} task={p} onOpen={onOpenTask}>
                      <button type="button" className="btn btn-sm btn-link p-0" disabled={busy}
                        aria-label={t('task.replacePrereq', { id: p.task_id })}
                        onClick={() => { setReplacePrereq(p); setNewPrereq('') }}>
                        {t('common.replace')}
                      </button>
                      <button type="button" className="btn btn-sm btn-link text-danger p-0" title={t('task.removeDependency')}
                        aria-label={t('task.removePrereq', { id: p.task_id })} disabled={busy}
                        onClick={() => act(() => api.removeDependency(taskId, p.task_id), { message: t('task.prereqRemoved') })}>
                        <i className="bi bi-x-lg" />
                      </button>
                    </TaskLink>
                  ))}
                  {task.prerequisites.length === 0 && <li className="list-group-item small text-body-tertiary">{t('task.noPrereqs')}</li>}
                </ul>
                {replacePrereq && <p className="small mb-1">{t('task.replacing', { title: replacePrereq.title })}</p>}
                <form className="d-flex gap-2 mb-4" onSubmit={async (e) => {
                  e.preventDefault()
                  if (!newPrereq) return
                  const nextId = Number(newPrereq)
                  const saveLink = replacePrereq
                    ? () => api.replaceDependency(taskId, replacePrereq.task_id, nextId)
                    : () => api.addDependency(taskId, nextId)
                  if (await act(saveLink, { message: t(replacePrereq ? 'task.prereqReplaced' : 'task.prereqAdded') })) {
                    setReplacePrereq(null)
                    setNewPrereq('')
                  }
                }}>
                  <select className="form-select form-select-sm" value={newPrereq} onChange={(e) => setNewPrereq(e.target.value)} aria-label={t(replacePrereq ? 'task.replacementPrereq' : 'task.addPrereq')}>
                    <option value="">{t('task.addPrereqOption')}</option>
                    {candidates.map((n) => (
                      <option key={n.task_id} value={n.task_id} disabled={Boolean(n.reason)}>
                        #{n.task_id} {n.title}{n.reason ? ` (${n.reason})` : ''}
                      </option>
                    ))}
                  </select>
                  <button className="btn btn-sm btn-outline-primary text-nowrap" disabled={!newPrereq || busy}>
                    <i className="bi bi-link-45deg me-1" />{t(replacePrereq ? 'common.replace' : 'task.link')}
                  </button>
                  {replacePrereq && (
                    <button type="button" className="btn btn-sm btn-light" disabled={busy}
                      onClick={() => { setReplacePrereq(null); setNewPrereq('') }}>{t('common.cancel')}</button>
                  )}
                </form>

                <h6 className="small text-uppercase text-body-secondary fw-semibold">{t('task.waitingOnThis', { count: task.dependents.length })}</h6>
                <ul className="list-group list-group-flush mb-4">
                  {task.dependents.map((d) => <TaskLink key={d.task_id} task={d} onOpen={onOpenTask} />)}
                  {task.dependents.length === 0 && <li className="list-group-item small text-body-tertiary">{t('task.noDependents')}</li>}
                </ul>

                <details className="small">
                  <summary className="text-body-secondary">
                    {t('task.fullChain', { up: task.all_prerequisites.length, down: task.all_dependents.length })}
                  </summary>
                  <div className="mt-2">
                    <div className="fw-semibold mb-1">{t('task.waitsOn')}</div>
                    <ChainList items={task.all_prerequisites} onOpen={onOpenTask} empty={t('common.nothing')} />
                    <div className="fw-semibold mt-3 mb-1">{t('task.waitedBy')}</div>
                    <ChainList items={task.all_dependents} onOpen={onOpenTask} empty={t('common.nothing')} />
                    <div className="text-body-tertiary mt-2">{t('task.chainHint')}</div>
                  </div>
                </details>
              </>
            )}

            {tab === 'impact' && <ImpactPanel task={task} autoRun={initialTab === 'impact'} onOpenTask={onOpenTask} />}

            {tab === 'history' && (
              <ul className="list-unstyled timeline mb-0">
                {task.history.map((h) => (
                  <li key={h.history_id} className="d-flex gap-2 mb-2 small">
                    <Avatar name={h.changed_by_name || '?'} size={22} />
                    <div>
                      <span className="fw-semibold">{h.changed_by_name || t('common.someone')}</span> {describeHistory(h)}
                      <div className="text-body-tertiary">{formatDateTime(h.changed_at)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
