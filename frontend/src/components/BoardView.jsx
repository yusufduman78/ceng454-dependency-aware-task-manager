import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api.js'
import { PRIORITIES, STATUSES, plural, statusInfo } from '../lib/format.js'
import { formatUnblockedToast, formatWaitingFor, joinTaskNumbers, newlyUnblockedTasks, openPrerequisites } from '../lib/graph.js'
import { useI18n } from '../i18n/index.jsx'
import { useToast } from './feedback.jsx'
import { Avatar, DeadlineText, ErrorAlert, PriorityBadge, Spinner, useHotkey } from './ui.jsx'

const EMPTY_FILTERS = { q: '', priority: '', assignee: '', deadline: '', ready: false, blocked: false, overdue: false }

// Filters live in the URL, so a refresh, the back button, or a shared link keeps them.
function readFilters(params) {
  return {
    q: params.get('q') || '',
    priority: params.get('priority') || '',
    assignee: params.get('assignee') || '',
    deadline: params.get('deadline') || '',
    ready: params.get('ready') === '1',
    blocked: params.get('blocked') === '1',
    overdue: params.get('overdue') === '1',
  }
}

// A blocked task can only stay in To do until its prerequisites are done.
const canMove = (task, status) => !task.is_blocked || status === 'todo'

function TaskCard({ task, onOpen, onDragStart, onDragEnd, isBlocker }) {
  const { t } = useI18n()
  return (
    <div
      className={`card task-card task-card-enter border-0 shadow-sm mb-2 ${task.is_blocked ? 'is-blocked' : ''} ${task.is_overdue ? 'is-overdue' : ''} ${isBlocker ? 'is-blocker' : ''}`}
      draggable
      onDragStart={(e) => onDragStart(e, task)}
      onDragEnd={onDragEnd}
      onClick={() => onOpen(task.task_id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen(task.task_id)}
    >
      <div className="card-body p-3">
        <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
          <span className="small text-body-tertiary">#{task.task_id}</span>
          {isBlocker && (
            <span className="badge blocker-badge me-auto"><i className="bi bi-exclamation-circle me-1" />{t('board.finishFirst')}</span>
          )}
          <PriorityBadge priority={task.priority} />
        </div>
        <div className={`fw-semibold mb-2 ${task.status === 'done' ? 'text-decoration-line-through text-body-secondary' : ''}`}>
          {task.title}
        </div>
        <div className="d-flex flex-wrap gap-1 mb-2">
          {task.is_blocked && (
            <span className="badge text-bg-danger-subtle border border-danger-subtle text-danger-emphasis"
              title={t('board.waitingTitle', { prereqs: plural(task.open_prerequisite_count, 'unfinishedPrerequisite') })}>
              <i className="bi bi-lock-fill me-1" />
              {t('board.blockedBy', { count: task.open_prerequisite_count })}
            </span>
          )}
          {task.prerequisite_count > 0 && !task.is_blocked && task.status !== 'done' && (
            <span className="badge text-bg-success-subtle text-success-emphasis" title={t('board.allDone')}>
              <i className="bi bi-unlock me-1" />
              {t('common.ready')}
            </span>
          )}
          {task.dependent_count > 0 && (
            <span className="badge text-bg-light border text-body-secondary" title={t('board.waitingOnThis')}>
              <i className="bi bi-diagram-2 me-1" />
              {t('board.waiting', { count: task.dependent_count })}
            </span>
          )}
        </div>
        <div className="d-flex justify-content-between align-items-center small">
          <DeadlineText deadline={task.deadline} status={task.status} />
          {task.assignee_name ? <Avatar name={task.assignee_name} size={24} /> : <span className="text-body-tertiary"><i className="bi bi-person-dash" /></span>}
        </div>
      </div>
    </div>
  )
}

export default function BoardView({ project, graph, version, reload, openTask }) {
  const [tasks, setTasks] = useState(null)
  const [params, setParams] = useSearchParams()
  const [filters, setFilterState] = useState(() => readFilters(params))
  const [error, setError] = useState(null)
  const [dragOver, setDragOver] = useState(null)
  const [dragging, setDragging] = useState(null)
  const searchRef = useRef(null)
  const toast = useToast()
  const { t } = useI18n()

  useHotkey('/', () => searchRef.current?.focus())

  function setFilters(next) {
    setFilterState(next)
    setParams((prev) => {
      const p = new URLSearchParams(prev)
      for (const [k, v] of Object.entries(next)) {
        if (v === '' || v === false) p.delete(k)
        else p.set(k, v === true ? '1' : v)
      }
      return p
    }, { replace: true })
  }

  useEffect(() => {
    let alive = true
    const handle = setTimeout(() => {
      api
        .tasks(project.project_id, {
          q: filters.q,
          priority: filters.priority,
          assignee_id: filters.assignee && filters.assignee !== 'none' ? filters.assignee : undefined,
          unassigned: filters.assignee === 'none' ? true : undefined,
          ready: filters.ready ? true : undefined,
          blocked: filters.blocked ? true : undefined,
          overdue: filters.overdue ? true : undefined,
          due_within: filters.deadline && filters.deadline !== 'none' ? filters.deadline : undefined,
          no_deadline: filters.deadline === 'none' ? true : undefined,
        })
        .then((rows) => {
          if (!alive) return
          if (filters.ready) rows = rows.filter((x) => x.status !== 'done' && !x.is_blocked)
          setTasks(rows)
        })
        .catch((e) => alive && setError(e))
    }, 150)
    return () => {
      alive = false
      clearTimeout(handle)
    }
  }, [project.project_id, filters, version])

  const filtered = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS)
  // While a blocked card is dragged, name and highlight the prerequisites to finish first.
  const blockers = dragging?.is_blocked ? openPrerequisites(dragging.task_id, graph) : []
  const blockerIds = new Set(blockers.map((b) => b.task_id))

  function onDragStart(e, task) {
    e.dataTransfer.setData('text/plain', String(task.task_id))
    e.dataTransfer.effectAllowed = 'move'
    setDragging(task)
  }

  function onDragEnd() {
    setDragging(null)
    setDragOver(null)
  }

  async function onDrop(e, status) {
    e.preventDefault()
    setDragOver(null)
    setDragging(null)
    const id = Number(e.dataTransfer.getData('text/plain'))
    const task = tasks?.find((x) => x.task_id === id)
    if (!task || task.status === status) return
    if (!canMove(task, status)) {
      toast(formatWaitingFor(id, openPrerequisites(id, graph), task.open_prerequisite_count), 'warning')
      return
    }
    const unblocked = status === 'done' ? newlyUnblockedTasks(id, graph) : []
    // Move the card at once; the reload that follows brings the server's view.
    setTasks((ts) => ts.map((x) => (x.task_id === id ? { ...x, status } : x)))
    try {
      setError(null)
      await api.updateTask(id, { status })
      const base = t('board.moved', { id, status: statusInfo(status).label })
      toast(formatUnblockedToast(base, unblocked))
    } catch (err) {
      setError(err)
    }
    reload()
  }

  return (
    <>
      <div className="card border-0 shadow-sm mb-3">
        <div className="card-body py-2 d-flex flex-wrap align-items-center gap-2">
          <div className="input-group input-group-sm" style={{ maxWidth: 260 }}>
            <span className="input-group-text"><i className="bi bi-search" /></span>
            <input ref={searchRef} type="search" className="form-control" placeholder={t('board.search')} value={filters.q}
              aria-keyshortcuts="/" title={t('board.searchHint')}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })} aria-label={t('board.search')} />
          </div>
          <select className="form-select form-select-sm w-auto" value={filters.priority} aria-label={t('board.priorityFilter')}
            onChange={(e) => setFilters({ ...filters, priority: e.target.value })}>
            <option value="">{t('board.anyPriority')}</option>
            {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <select className="form-select form-select-sm w-auto" value={filters.assignee} aria-label={t('board.assigneeFilter')}
            onChange={(e) => setFilters({ ...filters, assignee: e.target.value })}>
            <option value="">{t('board.anyone')}</option>
            <option value="none">{t('common.unassigned')}</option>
            {project.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
          </select>
          <select className="form-select form-select-sm w-auto" value={filters.deadline} aria-label={t('board.deadlineFilter')}
            onChange={(e) => setFilters({ ...filters, deadline: e.target.value })}>
            <option value="">{t('board.anyDeadline')}</option>
            <option value="7">{t('board.due7')}</option>
            <option value="30">{t('board.due30')}</option>
            <option value="none">{t('deadline.none')}</option>
          </select>
          <input type="checkbox" className="btn-check" id="f-ready" checked={filters.ready}
            onChange={(e) => setFilters({ ...filters, ready: e.target.checked, blocked: e.target.checked ? false : filters.blocked })} />
          <label className="btn btn-sm btn-outline-success" htmlFor="f-ready" title={t('board.readyHint')}>
            <i className="bi bi-unlock me-1" />{t('common.ready')}
          </label>
          <input type="checkbox" className="btn-check" id="f-blocked" checked={filters.blocked}
            onChange={(e) => setFilters({ ...filters, blocked: e.target.checked, ready: e.target.checked ? false : filters.ready })} />
          <label className="btn btn-sm btn-outline-danger" htmlFor="f-blocked"><i className="bi bi-lock me-1" />{t('common.blocked')}</label>
          <input type="checkbox" className="btn-check" id="f-overdue" checked={filters.overdue}
            onChange={(e) => setFilters({ ...filters, overdue: e.target.checked })} />
          <label className="btn btn-sm btn-outline-warning" htmlFor="f-overdue"><i className="bi bi-alarm me-1" />{t('common.overdue')}</label>
          {filtered && (
            <button className="btn btn-sm btn-link" onClick={() => setFilters(EMPTY_FILTERS)}>{t('board.clearFilters')}</button>
          )}
          <span className="ms-auto small text-body-secondary d-none d-lg-inline">
            <i className="bi bi-arrows-move me-1" />{t('board.dragHint')}
          </span>
        </div>
      </div>

      <ErrorAlert error={error} onClose={() => setError(null)} />
      {!tasks ? (
        <Spinner />
      ) : (
        <div className="row g-3">
          {STATUSES.map((s) => {
            const col = tasks.filter((x) => x.status === s.value)
            const denied = dragging && dragging.status !== s.value && !canMove(dragging, s.value)
            return (
              <div className="col-12 col-lg-4" key={s.value}>
                <div
                  className={`board-column rounded-3 p-2 ${denied ? 'drop-denied' : dragOver === s.value ? 'drag-over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault()
                    e.dataTransfer.dropEffect = denied ? 'none' : 'move'
                    setDragOver(s.value)
                  }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={(e) => onDrop(e, s.value)}
                  data-status={s.value}
                >
                  <div className="d-flex align-items-center justify-content-between px-2 py-1 mb-2">
                    <span className="fw-semibold">
                      <i className={`bi ${s.icon} text-${s.color} me-2`} />
                      {s.label}
                    </span>
                    <span className="badge text-bg-light border">{col.length}</span>
                  </div>
                  {denied && (
                    <div className="drop-hint small text-danger-emphasis text-center rounded-2 py-2 mb-2">
                      <i className="bi bi-lock-fill me-1" />
                      {t('board.dropWaiting', { id: dragging.task_id, prereqs: plural(dragging.open_prerequisite_count, 'prerequisite') })}
                      {blockers.length > 0 && (
                        <div className="mt-1">
                          {t('board.finishFirstList', { list: joinTaskNumbers(blockers) })}
                        </div>
                      )}
                    </div>
                  )}
                  {col.map((x) => (
                    <TaskCard key={x.task_id} task={x} onOpen={openTask} onDragStart={onDragStart} onDragEnd={onDragEnd}
                      isBlocker={blockerIds.has(x.task_id)} />
                  ))}
                  {col.length === 0 && (
                    <div className="text-center small text-body-tertiary py-4">{t(filtered ? 'board.noMatching' : 'board.noTasks')}</div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
