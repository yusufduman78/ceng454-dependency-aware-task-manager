import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { formatDateTime } from '../lib/format.js'
import { useI18n } from '../i18n/index.jsx'
import { EmptyState, ErrorAlert, Spinner, StatusBadge } from './ui.jsx'

export default function ArchiveView({ projectId, version, openTask }) {
  const [result, setResult] = useState(null)
  const { t } = useI18n()

  useEffect(() => {
    let active = true
    api.tasks(projectId, { archived: true })
      .then((tasks) => active && setResult({ projectId, tasks }))
      .catch((error) => active && setResult({ projectId, error }))
    return () => {
      active = false
    }
  }, [projectId, version])

  if (result?.projectId !== projectId) return <Spinner />
  if (result.error) return <ErrorAlert error={result.error} />
  if (result.tasks.length === 0) {
    return <EmptyState icon="bi-archive" title={t('archive.empty')} />
  }

  return (
    <section className="card border-0 shadow-sm" aria-labelledby="archived-tasks-heading">
      <div className="card-header bg-transparent">
        <h2 id="archived-tasks-heading" className="h6 mb-0">{t('archive.title')}</h2>
      </div>
      <ul className="list-group list-group-flush">
        {result.tasks.map((task) => (
          <li key={task.task_id} className="list-group-item d-flex flex-wrap align-items-center gap-2">
            <button type="button" className="btn btn-link p-0 me-auto text-start text-break"
              onClick={() => openTask(task.task_id)}>
              #{task.task_id} {task.title}
            </button>
            <StatusBadge status={task.status} />
            <span className="small text-body-secondary">
              {t('archive.at', { date: <time dateTime={task.archived_at}>{formatDateTime(task.archived_at)}</time> })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
