export const STATUSES = [
  { value: 'todo', label: 'To do', icon: 'bi-circle', color: 'secondary' },
  { value: 'in_progress', label: 'In progress', icon: 'bi-play-circle', color: 'primary' },
  { value: 'done', label: 'Done', icon: 'bi-check-circle-fill', color: 'success' },
]

export const PRIORITIES = [
  { value: 'critical', label: 'Critical', color: 'danger' },
  { value: 'high', label: 'High', color: 'warning' },
  { value: 'medium', label: 'Medium', color: 'info' },
  { value: 'low', label: 'Low', color: 'secondary' },
]

// The interface is in English, so dates use an English format as well.
const LOCALE = 'en-GB'

export const statusInfo =(v) => STATUSES.find((s) => s.value === v) || STATUSES[0]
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
  return d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatDateTime(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString(LOCALE, {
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
  if (n === null) return 'No deadline'
  if (n === 0) return 'Due today'
  if (n === 1) return 'Due tomorrow'
  if (n > 1) return `Due in ${n} days`
  if (n === -1) return '1 day overdue'
  return `${-n} days overdue`
}

export function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

const FIELD_LABELS = {
  title: 'title', status: 'status', priority: 'priority', assignee: 'assignee',
  deadline: 'deadline', estimated_days: 'estimate', description: 'description',
  prerequisite: 'prerequisite',
}

export function describeHistory(h) {
  const field = FIELD_LABELS[h.field_name] || h.field_name
  const show = (v) => {
    if (v === null || v === undefined || v === '') return 'none'
    if (h.field_name === 'status') return statusInfo(v).label
    return v
  }
  switch (h.change_type) {
    case 'created':
      return 'created the task'
    case 'dependency_added':
      return `added prerequisite ${h.new_value}`
    case 'dependency_removed':
      return `removed prerequisite ${h.old_value}`
    default:
      if (h.field_name === 'description') return 'edited the description'
      if (h.field_name === 'archived_at') return 'archived the task'
      return `changed ${field} from ${show(h.old_value)} to ${show(h.new_value)}`
  }
}
