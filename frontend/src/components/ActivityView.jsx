import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { describeHistory, formatDate, formatDateTime } from '../lib/format.js'
import { Avatar, EmptyState, ErrorAlert, Spinner } from './ui.jsx'

const ICONS = {
  created: 'bi-plus-circle text-success',
  updated: 'bi-pencil text-primary',
  dependency_added: 'bi-link-45deg text-info',
  dependency_removed: 'bi-x-circle text-danger',
}

/** Project-wide change history grouped by day. */
export default function ActivityView({ project, version, openTask }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    api.activity(project.project_id, 200).then(setItems).catch(setError)
  }, [project.project_id, version])

  if (error) return <ErrorAlert error={error} />
  if (!items) return <Spinner />
  if (items.length === 0) return <EmptyState icon="bi-clock-history" title="No activity yet" />

  const days = []
  for (const h of items) {
    const day = formatDate(h.changed_at)
    if (!days.length || days[days.length - 1].day !== day) days.push({ day, items: [] })
    days[days.length - 1].items.push(h)
  }

  return (
    <div className="card border-0 shadow-sm">
      <div className="card-body">
        <p className="small text-body-secondary">The latest {items.length} changes to tasks in this project.</p>
        {days.map((d) => (
          <div key={d.day} className="mb-3">
            <div className="small fw-semibold text-uppercase text-body-secondary border-bottom pb-1 mb-2">{d.day}</div>
            <ul className="list-unstyled mb-0">
              {d.items.map((h) => (
                <li key={h.history_id} className="d-flex align-items-start gap-2 py-1">
                  <i className={`bi ${ICONS[h.change_type] || 'bi-dot'} mt-1`} />
                  <Avatar name={h.changed_by_name || '?'} size={22} />
                  <div className="small flex-grow-1">
                    <span className="fw-semibold">{h.changed_by_name || 'Someone'}</span>{' '}
                    {h.field_name === 'archived_at' ? 'archived' : h.change_type === 'created' ? 'created' : `${describeHistory(h)} on`}{' '}
                    <button type="button" className="btn btn-link btn-sm p-0 align-baseline text-decoration-none" onClick={() => openTask(h.task_id)}>
                      #{h.task_id} {h.task_title}
                    </button>
                  </div>
                  <span className="small text-body-tertiary text-nowrap">{formatDateTime(h.changed_at).split(', ').pop()}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}
