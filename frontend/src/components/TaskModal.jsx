import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api.js'
import { describeHistory, formatDate, formatDateTime, PRIORITIES, STATUSES } from '../lib/format.js'
import { downstream, formatUnblockedToast, newlyUnblockedTasks } from '../lib/graph.js'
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
        What happens downstream if this task finishes late? Dependent tasks inherit the delay along the longest chain of prerequisites.
      </p>
      <form className="d-flex align-items-center gap-2 mb-3" onSubmit={run}>
        <label htmlFor="delay" className="small text-nowrap">
          If it finishes{!task.deadline && ' (no deadline: counted from today)'}
        </label>
        <input id="delay" type="number" min={0} max={365} className="form-control form-control-sm" style={{ width: 80 }}
          value={delay} onChange={(e) => setDelay(Number(e.target.value))} />
        <span className="small text-nowrap">days late</span>
        <button className="btn btn-sm btn-outline-primary" disabled={busy}>
          <i className="bi bi-lightning-charge me-1" />Analyze impact
        </button>
      </form>
      <ErrorAlert error={error} />
      {result && result.affected.length === 0 && (
        <div className="alert alert-success py-2 small mb-0"><i className="bi bi-check2-circle me-1" />No unfinished task depends on this one.</div>
      )}
      {result && result.affected.length > 0 && (
        <>
          <div className={`alert py-2 small ${missed.length ? 'alert-warning' : 'alert-info'}`}>
            {result.affected.length} downstream task(s), {delayed.length} finish later, {missed.length} miss their deadline.
          </div>
          <div className="table-responsive">
            <table className="table table-sm align-middle small mb-0">
              <thead>
                <tr><th>Task</th><th>Depth</th><th>Deadline</th><th>Baseline finish</th><th>Projected finish</th><th>Added delay</th><th>Past deadline</th></tr>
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
                    <td>{a.additional_delay_days}d</td>
                    <td>{a.slip_days === null ? '—' : a.slip_days > 0 ? <strong className="text-danger">+{a.slip_days}d</strong> : <span className="text-success">on time</span>}</td>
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
  if (items.length === 0) return <div className="small text-body-tertiary">{empty}</div>
  return (
    <div className="d-flex flex-wrap gap-1">
      {items.map((t) => (
        <button key={t.task_id} type="button" onClick={() => onOpen(t.task_id)}
          className={`btn btn-sm chain-chip ${t.status === 'done' ? 'btn-outline-success' : 'btn-outline-secondary'}`}
          title={`${t.depth} step(s) away`}>
          #{t.task_id} {t.title}
          <span className="badge text-bg-light ms-1">{t.depth}</span>
        </button>
      ))}
    </div>
  )
}

export default function TaskModal({ taskId, initialTab = 'deps', project, graph, onClose, onChanged, onOpenTask }) {
  const confirm = useConfirm()
  const toast = useToast()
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
      api.task(taskId).then((t) => {
        if (t.project_id !== project.project_id) throw new Error('This task does not belong to this project.')
        setTask(t)
        if (resetForm) {
          const initial = formFromTask(t)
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
    act(() => api.updateTask(taskId, changes), { message: 'Task saved', resetForm: true })
  }

  async function requestClose() {
    if (dirty && !(await confirm({
      title: 'Discard changes?',
      body: 'You have unsaved changes to this task.',
      confirmLabel: 'Discard',
      danger: true,
    }))) return
    onClose()
  }

  async function archive() {
    const ok = await confirm({
      title: 'Archive task',
      body: (
        <>
          Move <strong>#{task.task_id} {task.title}</strong> to the project Archive?
          You can still open it there and see its history.
          If this task is unfinished, tasks that depend on it will still be blocked.
          {dirty && ' Unsaved changes will be discarded.'}
        </>
      ),
      confirmLabel: 'Archive task',
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      await api.archiveTask(taskId)
      toast(`Task #${taskId} moved to Archive`)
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
        ? 'depends on this task'
        : started && n.status !== 'done'
          ? 'not done, and this task has started'
          : null,
    }))

  return (
    <Modal
      title={task ? <span><span className="text-body-tertiary me-2">#{task.task_id}</span>{task.title}</span> : 'Task'}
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
                Archived <time dateTime={task.archived_at}>{formatDateTime(task.archived_at)}</time>
              </div>
            )}
            {task.is_blocked && (
              <div className="alert alert-danger py-2 small">
                <i className="bi bi-lock-fill me-1" />
                Blocked: {task.open_prerequisite_count} prerequisite(s) are not done yet. It cannot be started or completed.
              </div>
            )}
            <div className="btn-group w-100 mb-3" role="group" aria-label="Change status">
              {STATUSES.map((s) => (
                <button key={s.value} type="button"
                  className={`btn btn-sm ${task.status === s.value ? `btn-${s.color}` : `btn-outline-${s.color}`}`}
                  disabled={busy || task.status === s.value || (task.is_blocked && s.value !== 'todo')}
                  onClick={() => {
                    const unblocked = s.value === 'done' ? newlyUnblockedTasks(taskId, graph) : []
                    const message = formatUnblockedToast(`Moved to ${s.label}`, unblocked)
                    act(() => api.updateTask(taskId, { status: s.value }), { message })
                  }}>
                  <i className={`bi ${s.icon} me-1`} />{s.label}
                </button>
              ))}
            </div>
            <form onSubmit={save}>
              <div className="mb-2">
                <label className="form-label small mb-1" htmlFor="et">Title</label>
                <input id="et" className="form-control form-control-sm" required maxLength={200} value={form.title} onChange={set('title')} />
              </div>
              <div className="mb-2">
                <label className="form-label small mb-1" htmlFor="ed">Description</label>
                <textarea id="ed" className="form-control form-control-sm" rows={3} maxLength={10000} value={form.description} onChange={set('description')} />
              </div>
              <div className="row g-2 mb-3">
                <div className="col-6">
                  <label className="form-label small mb-1" htmlFor="ep">Priority</label>
                  <select id="ep" className="form-select form-select-sm" value={form.priority} onChange={set('priority')}>
                    {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1" htmlFor="ea">Assignee</label>
                  <select id="ea" className="form-select form-select-sm" value={form.assignee_id} onChange={set('assignee_id')}>
                    <option value="">Unassigned</option>
                    {project.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
                  </select>
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1" htmlFor="edl">Deadline</label>
                  <input id="edl" type="date" className="form-control form-control-sm" value={form.deadline} onChange={set('deadline')} />
                </div>
                <div className="col-6">
                  <label className="form-label small mb-1" htmlFor="ee">Estimate (days)</label>
                  <input id="ee" type="number" min={1} max={365} required className="form-control form-control-sm" value={form.estimated_days} onChange={set('estimated_days')} />
                </div>
              </div>
              <div className="d-flex justify-content-between align-items-center gap-2">
                {!task.archived_at && (
                  <button type="button" className="btn btn-sm btn-outline-secondary" onClick={archive} disabled={busy}>
                    <i className="bi bi-archive me-1" aria-hidden="true" />Archive task
                  </button>
                )}
                <div className="d-flex align-items-center gap-2 ms-auto">
                  {dirty && (
                    <>
                      <span className="small text-warning-emphasis">Unsaved changes</span>
                      <button type="button" className="btn btn-sm btn-light" onClick={() => setForm(baseline)}>Reset</button>
                    </>
                  )}
                  <button className="btn btn-sm btn-primary" disabled={busy || !dirty}>
                    <i className="bi bi-check2 me-1" />Save
                  </button>
                </div>
              </div>
            </form>
            <div className="small text-body-tertiary mt-3">
              Created {formatDateTime(task.created_at)} · updated {formatDateTime(task.updated_at)}
              {task.completed_at && <> · completed {formatDateTime(task.completed_at)}</>}
            </div>
          </div>

          <div className="col-lg-7">
            <ul className="nav nav-tabs mb-3">
              {[
                ['deps', 'bi-diagram-3', 'Dependencies'],
                ['impact', 'bi-lightning-charge', 'Delay impact'],
                ['history', 'bi-clock-history', `History (${task.history.length})`],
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
                <h6 className="small text-uppercase text-body-secondary fw-semibold">Prerequisites ({task.prerequisites.length})</h6>
                <ul className="list-group list-group-flush mb-2">
                  {task.prerequisites.map((p) => (
                    <TaskLink key={p.task_id} task={p} onOpen={onOpenTask}>
                      <button type="button" className="btn btn-sm btn-link p-0" disabled={busy}
                        aria-label={`Replace prerequisite #${p.task_id}`}
                        onClick={() => { setReplacePrereq(p); setNewPrereq('') }}>
                        Replace
                      </button>
                      <button type="button" className="btn btn-sm btn-link text-danger p-0" title="Remove dependency"
                        aria-label={`Remove prerequisite #${p.task_id}`} disabled={busy}
                        onClick={() => act(() => api.removeDependency(taskId, p.task_id), { message: 'Prerequisite removed' })}>
                        <i className="bi bi-x-lg" />
                      </button>
                    </TaskLink>
                  ))}
                  {task.prerequisites.length === 0 && <li className="list-group-item small text-body-tertiary">None. This task can start any time.</li>}
                </ul>
                {replacePrereq && <p className="small mb-1">Replacing {replacePrereq.title}</p>}
                <form className="d-flex gap-2 mb-4" onSubmit={async (e) => {
                  e.preventDefault()
                  if (!newPrereq) return
                  const nextId = Number(newPrereq)
                  const saveLink = replacePrereq
                    ? () => api.replaceDependency(taskId, replacePrereq.task_id, nextId)
                    : () => api.addDependency(taskId, nextId)
                  if (await act(saveLink, { message: replacePrereq ? 'Prerequisite replaced' : 'Prerequisite added' })) {
                    setReplacePrereq(null)
                    setNewPrereq('')
                  }
                }}>
                  <select className="form-select form-select-sm" value={newPrereq} onChange={(e) => setNewPrereq(e.target.value)} aria-label={replacePrereq ? 'Replacement prerequisite' : 'Add prerequisite'}>
                    <option value="">Add a prerequisite…</option>
                    {candidates.map((n) => (
                      <option key={n.task_id} value={n.task_id} disabled={Boolean(n.reason)}>
                        #{n.task_id} {n.title}{n.reason ? ` (${n.reason})` : ''}
                      </option>
                    ))}
                  </select>
                  <button className="btn btn-sm btn-outline-primary text-nowrap" disabled={!newPrereq || busy}>
                    <i className="bi bi-link-45deg me-1" />{replacePrereq ? 'Replace' : 'Link'}
                  </button>
                  {replacePrereq && (
                    <button type="button" className="btn btn-sm btn-light" disabled={busy}
                      onClick={() => { setReplacePrereq(null); setNewPrereq('') }}>Cancel</button>
                  )}
                </form>

                <h6 className="small text-uppercase text-body-secondary fw-semibold">Waiting on this task ({task.dependents.length})</h6>
                <ul className="list-group list-group-flush mb-4">
                  {task.dependents.map((d) => <TaskLink key={d.task_id} task={d} onOpen={onOpenTask} />)}
                  {task.dependents.length === 0 && <li className="list-group-item small text-body-tertiary">No task depends on this one.</li>}
                </ul>

                <details className="small">
                  <summary className="text-body-secondary">
                    Full chain: {task.all_prerequisites.length} upstream, {task.all_dependents.length} downstream task(s)
                  </summary>
                  <div className="mt-2">
                    <div className="fw-semibold mb-1">Everything this task waits on</div>
                    <ChainList items={task.all_prerequisites} onOpen={onOpenTask} empty="Nothing." />
                    <div className="fw-semibold mt-3 mb-1">Everything that waits on this task</div>
                    <ChainList items={task.all_dependents} onOpen={onOpenTask} empty="Nothing." />
                    <div className="text-body-tertiary mt-2">The number on each task is how many links away it is.</div>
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
                      <span className="fw-semibold">{h.changed_by_name || 'Someone'}</span> {describeHistory(h)}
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
