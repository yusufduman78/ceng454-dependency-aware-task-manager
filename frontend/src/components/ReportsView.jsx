import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import { formatDate, plural } from '../lib/format.js'
import { DonutChart } from '../arc/donut-chart.tsx'
import { Gauge } from '../arc/gauge.tsx'
import { motionTokens } from '../arc/motion-tokens.ts'
import { motion, useReducedMotion } from 'motion/react'
import { Avatar, EmptyState, ErrorAlert, PriorityBadge, Spinner } from './ui.jsx'
import { StatCard } from './StatCard.jsx'
import { useI18n } from '../i18n/index.jsx'

// The band the done share reaches names the state, so it never rests on color alone.
const PROGRESS_BANDS = [
  { from: 0, tone: 'warning', label: 'reports.started' },
  { from: 25, tone: 'accent', label: 'reports.underway' },
  { from: 75, tone: 'accent', label: 'reports.nearly' },
  { from: 100, tone: 'success', label: 'reports.complete' },
]

function Section({ title, icon, children, count, action }) {
  return (
    <div className="card border-0 shadow-sm h-100">
      <div className="card-header bg-transparent fw-semibold d-flex align-items-center">
        <i className={`bi ${icon} me-2`} />
        {title}
        {count !== undefined && <span className="badge text-bg-light border ms-2">{count}</span>}
        {action && <div className="ms-auto">{action}</div>}
      </div>
      <div className="card-body">{children}</div>
    </div>
  )
}

export default function ReportsView({ project, version, openTask }) {
  const [rep, setRep] = useState(null)
  const [error, setError] = useState(null)
  const reduceMotion = useReducedMotion()
  const { t } = useI18n()

  useEffect(() => {
    api.reports(project.project_id).then(setRep).catch(setError)
  }, [project.project_id, version])

  if (error) return <ErrorAlert error={error} />
  if (!rep) return <Spinner />
  const s = rep.summary
  const maxLoad = Math.max(1, ...rep.workload.map((w) => w.open_estimated_days))

  const TaskBtn = ({ task }) => (
    <button type="button" className="btn btn-link p-0 text-start text-decoration-none" onClick={() => openTask(task.task_id)}>
      <span className="text-body-tertiary small me-1">#{task.task_id}</span>{task.title}
    </button>
  )

  return (
    <div className="row g-3">
      <div className="col-6 col-xl-2"><StatCard label={t('common.tasks')} value={s.total} icon="bi-list-task" /></div>
      <div className="col-6 col-xl-2"><StatCard label={t('status.done')} value={Number(s.percent_done)} suffix="%" icon="bi-check2-circle" tone="success" hint={t('reports.ofTotal', { done: s.done, total: s.total })} /></div>
      <div className="col-6 col-xl-2"><StatCard label={t('status.in_progress')} value={s.in_progress} icon="bi-play-circle" tone="primary" /></div>
      <div className="col-6 col-xl-2"><StatCard label={t('common.blocked')} value={s.blocked} icon="bi-lock" tone="danger" /></div>
      <div className="col-6 col-xl-2"><StatCard label={t('common.overdue')} value={s.overdue} icon="bi-alarm" tone="warning" /></div>
      <div className="col-6 col-xl-2"><StatCard label={t('reports.remaining')} value={Number(s.remaining_days)} suffix={t('common.days', { n: '' })} icon="bi-hourglass-split" tone="info" hint={t('reports.unassigned', { count: s.unassigned })} /></div>

      <div className="col-12 col-lg-5 col-xl-4">
        <Section title={t('reports.progress')} icon="bi-speedometer2">
          <div className="d-flex justify-content-center">
            <Gauge
              value={Number(s.percent_done)}
              label={t('status.done')}
              detail={t('reports.ofTasks', { done: s.done, count: s.total })}
              thresholds={PROGRESS_BANDS.map((b) => ({ ...b, label: t(b.label) }))}
            />
          </div>
        </Section>
      </div>

      <div className="col-12 col-lg-7 col-xl-8">
        <Section title={t('reports.byStatus')} icon="bi-pie-chart">
          <DonutChart
            label={t('reports.byStatus')}
            unit={t('reports.unit')}
            totalLabel={t('reports.total')}
            otherLabel={t('reports.other')}
            size={190}
            thickness={22}
            data={[
              { key: 'done', label: t('status.done'), value: s.done, color: 'var(--success)' },
              { key: 'in_progress', label: t('status.in_progress'), value: s.in_progress, color: 'var(--progress)' },
              { key: 'todo', label: t('status.todo'), value: s.todo, color: 'var(--todo)' },
            ]}
            emptyLabel={t('reports.noTasks')}
          />
        </Section>
      </div>

      <div className="col-12">
        <Section
          title={t('reports.critical')}
          icon="bi-signpost-split"
          action={
            rep.critical_path.tasks.length > 0 && (
              <Link className="btn btn-sm btn-outline-primary" to={`/projects/${project.project_id}/graph?focus=critical`}>
                <i className="bi bi-diagram-3 me-1" />{t('common.showInGraph')}
              </Link>
            )
          }
        >
          {rep.critical_path.tasks.length === 0 ? (
            <div className="small text-body-secondary">{t('reports.allDone')}</div>
          ) : (
            <>
              <div className="small text-body-secondary mb-2">
                {t('reports.criticalIntro', { days: <strong>{plural(rep.critical_path.total_days, 'day')}</strong> })}
              </div>
              <div className="d-flex flex-wrap align-items-center gap-2">
                {rep.critical_path.tasks.map((ct, i) => (
                  <motion.span
                    key={ct.task_id}
                    className="d-flex align-items-center gap-2"
                    initial={reduceMotion ? false : { opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ ...motionTokens.spring.smooth, delay: i * 0.12 }}
                  >
                    {i > 0 && <i className="bi bi-arrow-right text-body-tertiary" />}
                    <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => openTask(ct.task_id)}>
                      #{ct.task_id} {ct.title}
                      {ct.estimated_days != null && <span className="badge text-bg-light border ms-1">{t('common.days', { n: ct.estimated_days })}</span>}
                    </button>
                  </motion.span>
                ))}
              </div>
            </>
          )}
        </Section>
      </div>

      <div className="col-12 col-xl-6">
        <Section title={t('reports.workload')} icon="bi-people">
          <table className="table table-sm align-middle mb-0">
            <thead><tr><th>{t('common.member')}</th><th className="text-end">{t('status.todo')}</th><th className="text-end">{t('status.in_progress')}</th><th className="text-end">{t('status.done')}</th><th className="text-end">{t('common.overdue')}</th><th style={{ width: '30%' }}>{t('reports.openWork')}</th></tr></thead>
            <tbody>
              {rep.workload.map((w, i) => (
                <tr key={w.user_id}>
                  <td><Avatar name={w.full_name} size={22} /> <span className="ms-1">{w.full_name}</span></td>
                  <td className="text-end">{w.todo}</td>
                  <td className="text-end">{w.in_progress}</td>
                  <td className="text-end">{w.done}</td>
                  <td className={`text-end ${w.overdue ? 'text-danger fw-semibold' : ''}`}>{w.overdue}</td>
                  <td>
                    <div className="d-flex align-items-center gap-2">
                      <div className="progress flex-grow-1" style={{ height: 8 }}>
                        <motion.div
                          className="progress-bar"
                          initial={reduceMotion ? false : { width: 0 }}
                          animate={{ width: `${(100 * w.open_estimated_days) / maxLoad}%` }}
                          transition={{ ...motionTokens.spring.smooth, delay: i * motionTokens.stagger.item * 2 }}
                        />
                      </div>
                      <span className="small text-body-secondary">{t('common.days', { n: w.open_estimated_days })}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>

      <div className="col-12 col-xl-6">
        <Section title={t('reports.blockedTasks')} icon="bi-lock" count={rep.blocked.length}>
          {rep.blocked.length === 0 ? <EmptyState icon="bi-unlock" title={t('reports.nothingBlocked')} /> : (
            <ul className="list-unstyled mb-0">
              {rep.blocked.map((bt) => (
                <li key={bt.task_id} className="mb-2">
                  <TaskBtn task={bt} /> <PriorityBadge priority={bt.priority} />
                  <div className="small text-body-secondary">
                    {t('reports.waitingOn', { list: bt.waiting_on.map((w) => `#${w.task_id} ${w.title}`).join(', ') })}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="col-12 col-xl-6">
        <Section title={t('reports.overdueTasks')} icon="bi-alarm" count={rep.overdue.length}>
          {rep.overdue.length === 0 ? <EmptyState icon="bi-emoji-smile" title={t('reports.nothingOverdue')} /> : (
            <table className="table table-sm align-middle mb-0">
              <thead><tr><th>{t('common.task')}</th><th>{t('common.assignee')}</th><th>{t('common.deadline')}</th><th className="text-end">{t('reports.late')}</th><th className="text-end">{t('reports.waiting')}</th><th /></tr></thead>
              <tbody>
                {rep.overdue.map((ot) => (
                  <tr key={ot.task_id}>
                    <td><TaskBtn task={ot} /></td>
                    <td className="small">{ot.assignee_name || '—'}</td>
                    <td className="small">{formatDate(ot.deadline)}</td>
                    <td className="text-end text-danger fw-semibold">{t('common.days', { n: ot.days_overdue })}</td>
                    <td className="text-end small">{ot.direct_dependents}</td>
                    <td className="text-end">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary py-0 px-2"
                        onClick={() => openTask(ot.task_id, 'impact')}
                        title={t('reports.impactHint')}
                      >
                        <i className="bi bi-lightning-charge me-1" />{t('reports.impact')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>

      <div className="col-12 col-xl-6">
        <Section title={t('reports.upcoming')} icon="bi-calendar-week" count={rep.upcoming.length}>
          {rep.upcoming.length === 0 ? <EmptyState icon="bi-calendar-check" title={t('reports.noUpcoming')} /> : (
            <table className="table table-sm align-middle mb-0">
              <tbody>
                {rep.upcoming.map((ut) => (
                  <tr key={ut.task_id}>
                    <td><TaskBtn task={ut} /></td>
                    <td className="small">{ut.assignee_name || '—'}</td>
                    <td className="small text-end">{ut.days_left === 0 ? t('reports.today') : t('reports.inDays', { days: plural(ut.days_left, 'day') })}</td>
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
