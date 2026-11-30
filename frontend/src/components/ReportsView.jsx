import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { formatDate, plural } from '../lib/format.js'
import { Avatar, EmptyState, ErrorAlert, PriorityBadge, Spinner, StatCard } from './ui.jsx'

function Section({ title, icon, children, count }) {
  return (
    <div className="card border-0 shadow-sm h-100">
      <div className="card-header bg-transparent fw-semibold d-flex align-items-center">
        <i className={`bi ${icon} me-2`} />
        {title}
        {count !== undefined && <span className="badge text-bg-light border ms-2">{count}</span>}
      </div>
      <div className="card-body">{children}</div>
    </div>
  )
}

export default function ReportsView({ project, version, openTask }) {
  const [rep, setRep] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    api.reports(project.project_id).then(setRep).catch(setError)
  }, [project.project_id, version])

  if (error) return <ErrorAlert error={error} />
  if (!rep) return <Spinner />
  const s = rep.summary
  const pct = (n) => (s.total ? (100 * n) / s.total : 0)
  const maxLoad = Math.max(1, ...rep.workload.map((w) => w.open_estimated_days))

  const TaskBtn = ({ t }) => (
    <button type="button" className="btn btn-link p-0 text-start text-decoration-none" onClick={() => openTask(t.task_id)}>
      <span className="text-body-tertiary small me-1">#{t.task_id}</span>{t.title}
    </button>
  )

  return (
    <div className="row g-3">
      <div className="col-6 col-xl-2"><StatCard label="Tasks" value={s.total} icon="bi-list-task" /></div>
      <div className="col-6 col-xl-2"><StatCard label="Done" value={`${Number(s.percent_done)}%`} icon="bi-check2-circle" tone="success" hint={`${s.done} of ${s.total}`} /></div>
      <div className="col-6 col-xl-2"><StatCard label="In progress" value={s.in_progress} icon="bi-play-circle" tone="primary" /></div>
      <div className="col-6 col-xl-2"><StatCard label="Blocked" value={s.blocked} icon="bi-lock" tone="danger" /></div>
      <div className="col-6 col-xl-2"><StatCard label="Overdue" value={s.overdue} icon="bi-alarm" tone="warning" /></div>
      <div className="col-6 col-xl-2"><StatCard label="Work remaining" value={`${s.remaining_days}d`} icon="bi-hourglass-split" tone="info" hint={`${s.unassigned} unassigned`} /></div>

      <div className="col-12">
        <div className="card border-0 shadow-sm">
          <div className="card-body">
            <div className="fw-semibold mb-2">Progress</div>
            <div className="progress-stacked" style={{ height: 22 }}>
              <div className="progress" style={{ width: `${pct(s.done)}%` }}><div className="progress-bar bg-success">{s.done > 0 && `Done ${s.done}`}</div></div>
              <div className="progress" style={{ width: `${pct(s.in_progress)}%` }}><div className="progress-bar">{s.in_progress > 0 && `In progress ${s.in_progress}`}</div></div>
              <div className="progress" style={{ width: `${pct(s.todo)}%` }}><div className="progress-bar bg-secondary">{s.todo > 0 && `To do ${s.todo}`}</div></div>
            </div>
          </div>
        </div>
      </div>

      <div className="col-12">
        <Section title="Critical path" icon="bi-signpost-split">
          {rep.critical_path.tasks.length === 0 ? (
            <div className="small text-body-secondary">All tasks are done.</div>
          ) : (
            <>
              <div className="small text-body-secondary mb-2">
                The longest chain of unfinished, dependent work: at least <strong>{plural(rep.critical_path.total_days, 'day')}</strong> of work in sequence.
              </div>
              <div className="d-flex flex-wrap align-items-center gap-2">
                {rep.critical_path.tasks.map((t, i) => (
                  <span key={t.task_id} className="d-flex align-items-center gap-2">
                    {i > 0 && <i className="bi bi-arrow-right text-body-tertiary" />}
                    <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => openTask(t.task_id)}>
                      #{t.task_id} {t.title}
                    </button>
                  </span>
                ))}
              </div>
            </>
          )}
        </Section>
      </div>

      <div className="col-12 col-xl-6">
        <Section title="Team workload" icon="bi-people">
          <table className="table table-sm align-middle mb-0">
            <thead><tr><th>Member</th><th className="text-end">To do</th><th className="text-end">In progress</th><th className="text-end">Done</th><th className="text-end">Overdue</th><th style={{ width: '30%' }}>Open work</th></tr></thead>
            <tbody>
              {rep.workload.map((w) => (
                <tr key={w.user_id}>
                  <td><Avatar name={w.full_name} size={22} /> <span className="ms-1">{w.full_name}</span></td>
                  <td className="text-end">{w.todo}</td>
                  <td className="text-end">{w.in_progress}</td>
                  <td className="text-end">{w.done}</td>
                  <td className={`text-end ${w.overdue ? 'text-danger fw-semibold' : ''}`}>{w.overdue}</td>
                  <td>
                    <div className="d-flex align-items-center gap-2">
                      <div className="progress flex-grow-1" style={{ height: 8 }}>
                        <div className="progress-bar" style={{ width: `${(100 * w.open_estimated_days) / maxLoad}%` }} />
                      </div>
                      <span className="small text-body-secondary">{w.open_estimated_days}d</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>

      <div className="col-12 col-xl-6">
        <Section title="Blocked tasks" icon="bi-lock" count={rep.blocked.length}>
          {rep.blocked.length === 0 ? <EmptyState icon="bi-unlock" title="Nothing is blocked" /> : (
            <ul className="list-unstyled mb-0">
              {rep.blocked.map((t) => (
                <li key={t.task_id} className="mb-2">
                  <TaskBtn t={t} /> <PriorityBadge priority={t.priority} />
                  <div className="small text-body-secondary">
                    waiting on {t.waiting_on.map((w) => `#${w.task_id} ${w.title}`).join(', ')}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="col-12 col-xl-6">
        <Section title="Overdue tasks" icon="bi-alarm" count={rep.overdue.length}>
          {rep.overdue.length === 0 ? <EmptyState icon="bi-emoji-smile" title="Nothing is overdue" /> : (
            <table className="table table-sm align-middle mb-0">
              <thead><tr><th>Task</th><th>Assignee</th><th>Deadline</th><th className="text-end">Late</th><th className="text-end">Waiting</th></tr></thead>
              <tbody>
                {rep.overdue.map((t) => (
                  <tr key={t.task_id}>
                    <td><TaskBtn t={t} /></td>
                    <td className="small">{t.assignee_name || '—'}</td>
                    <td className="small">{formatDate(t.deadline)}</td>
                    <td className="text-end text-danger fw-semibold">{t.days_overdue}d</td>
                    <td className="text-end small">{t.direct_dependents}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>

      <div className="col-12 col-xl-6">
        <Section title="Due in the next 7 days" icon="bi-calendar-week" count={rep.upcoming.length}>
          {rep.upcoming.length === 0 ? <EmptyState icon="bi-calendar-check" title="No upcoming deadlines" /> : (
            <table className="table table-sm align-middle mb-0">
              <tbody>
                {rep.upcoming.map((t) => (
                  <tr key={t.task_id}>
                    <td><TaskBtn t={t} /></td>
                    <td className="small">{t.assignee_name || '—'}</td>
                    <td className="small text-end">{t.days_left === 0 ? 'today' : `in ${plural(t.days_left, 'day')}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>
    </div>
  )
}
