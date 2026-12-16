import { getLocale, t } from '../i18n/index.jsx'

// Labels are getters, so they follow the interface language when read.
const labelled = (prefix, items) =>
  items.map((item) => Object.defineProperty(item, 'label', { get: () => t(`${prefix}.${item.value}`), enumerable: true }))

export const STATUSES = labelled('status', [
  { value: 'todo', icon: 'bi-circle', color: 'secondary' },
  { value: 'in_progress', icon: 'bi-play-circle', color: 'primary' },
  { value: 'done', icon: 'bi-check-circle-fill', color: 'success' },
])

export const PRIORITIES = labelled('priority', [
  { value: 'critical', color: 'danger' },
  { value: 'high', color: 'warning' },
  { value: 'medium', color: 'info' },
  { value: 'low', color: 'secondary' },
])

export const statusInfo = (v) => STATUSES.find((s) => s.value === v) || STATUSES[0]
export const priorityInfo = (v) => PRIORITIES.find((p) => p.value === v) || PRIORITIES[2]

/** Parse 'YYYY-MM-DD' as a local calendar date (no time-zone shift). */
export function parseDate(value) {
  if (!value) return null
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function formatDate(value) {
  const d = parseDate(value)
  if (!d) return '—'
  return d.toLocaleDateString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatDateTime(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString(getLocale(), {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  })
}

/** Whole days from `today` until `value` (negative when in the past). */
export function daysUntil(value, today = new Date()) {
  const d = parseDate(value)
  if (!d) return null
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.round((d - t) / 86400000)
}

export function relativeDeadline(value, today) {
  const n = daysUntil(value, today)
  if (n === null) return t('deadline.none')
  if (n === 0) return t('deadline.today')
  if (n === 1) return t('deadline.tomorrow')
  if (n > 1) return t('deadline.inDays', { count: n })
  return t('deadline.overdue', { count: -n })
}

/** A counted noun, such as plural(3, 'task') -> "3 tasks" ("3 görev" in Turkish). */
export function plural(n, word) {
  return t(`count.${word}`, { count: n })
}

export function describeHistory(h) {
  const show = (v) => {
    if (v === null || v === undefined || v === '') return t('history.none')
    if (h.field_name === 'status') return statusInfo(v).label
    if (h.field_name === 'priority') return priorityInfo(v).label
    return v
  }
  switch (h.change_type) {
    case 'created':
      return t('history.created')
    case 'dependency_added':
      return t('history.dependencyAdded', { id: h.new_value })
    case 'dependency_removed':
      return t('history.dependencyRemoved', { id: h.old_value })
    default: {
      if (h.field_name === 'description') return t('history.description')
      if (h.field_name === 'archived_at') return t('history.archived')
      const key = `field.${h.field_name}`
      const field = t(key) === key ? h.field_name : t(key)
      return t('history.changed', { field, from: show(h.old_value), to: show(h.new_value) })
    }
  }
}
