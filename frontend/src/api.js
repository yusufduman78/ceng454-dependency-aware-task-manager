// Thin fetch wrapper for the FastAPI backend.
import { t } from './i18n/index.jsx'

const TOKEN_KEY = 'dtm.token'

export class ApiError extends Error {
  constructor(status, detail) {
    super(typeof detail === 'string' ? detail : detail?.message || 'Request failed')
    this.status = status
    this.detail = detail
  }
}

let onUnauthorized = () => {}
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn
}

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

export function describeError(detail, fallback) {
  // FastAPI 422 bodies are a list of {loc, msg}
  if (!Array.isArray(detail)) return typeof detail === 'string' ? detail : fallback
  return detail
    .map((d) => {
      const field = (d.loc || []).filter((p) => p !== 'body').join('.')
      return field ? `${field}: ${d.msg}` : d.msg
    })
    .join('; ')
}

export async function request(method, path, body) {
  const headers = {}
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let res
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, t('error.server'))
  }

  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 401 && token && tokenStore.get() === token) onUnauthorized()
    const detail = data?.detail
    // Structured details, such as a rejected cycle, keep their extra fields.
    throw new ApiError(res.status, typeof detail?.message === 'string' ? detail : describeError(detail, res.statusText))
  }
  return data
}

const qs = (params) => {
  const p = new URLSearchParams()
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, v)
  })
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const api = {
  login: (username, password) => request('POST', '/api/auth/login', { username, password }),
  register: (body) => request('POST', '/api/auth/register', body),
  logout: () => request('POST', '/api/auth/logout'),
  me: () => request('GET', '/api/auth/me'),
  changePassword: (current_password, new_password) =>
    request('POST', '/api/auth/password', { current_password, new_password }),
  myTasks: (includeDone) => request('GET', `/api/me/tasks${qs({ include_done: includeDone || undefined })}`),

  projects: () => request('GET', '/api/projects'),
  project: (id) => request('GET', `/api/projects/${id}`),
  createProject: (body) => request('POST', '/api/projects', body),
  updateProject: (id, body) => request('PATCH', `/api/projects/${id}`, body),
  deleteProject: (id) => request('DELETE', `/api/projects/${id}`),
  addMember: (id, username) => request('POST', `/api/projects/${id}/members`, { username }),
  removeMember: (id, userId) => request('DELETE', `/api/projects/${id}/members/${userId}`),
  transferOwner: (id, userId) => request('POST', `/api/projects/${id}/owner`, { user_id: userId }),
  activity: (id, limit = 100) => request('GET', `/api/projects/${id}/activity${qs({ limit })}`),
  searchUsers: (q) => request('GET', `/api/users${qs({ q })}`),

  tasks: (projectId, filters) => request('GET', `/api/projects/${projectId}/tasks${qs(filters)}`),
  createTask: (projectId, body) => request('POST', `/api/projects/${projectId}/tasks`, body),
  task: (id) => request('GET', `/api/tasks/${id}`),
  updateTask: (id, body) => request('PATCH', `/api/tasks/${id}`, body),
  archiveTask: (id) => request('DELETE', `/api/tasks/${id}`),
  addDependency: (id, dependsOn) =>
    request('POST', `/api/tasks/${id}/dependencies`, { depends_on_task_id: dependsOn }),
  replaceDependency: (id, previous, next) =>
    request('PATCH', `/api/tasks/${id}/dependencies/${previous}`, { depends_on_task_id: next }),
  removeDependency: (id, dependsOn) => request('DELETE', `/api/tasks/${id}/dependencies/${dependsOn}`),
  impact: (id, delayDays) => request('GET', `/api/tasks/${id}/impact${qs({ delay_days: delayDays })}`),

  reports: (projectId) => request('GET', `/api/projects/${projectId}/reports`),
  graph: (projectId) => request('GET', `/api/projects/${projectId}/graph`),

  adminUsers: () => request('GET', '/api/admin/users'),
  setRole: (userId, role) => request('PATCH', `/api/admin/users/${userId}/role`, { role }),
  adminOverview: () => request('GET', '/api/admin/reports/overview'),
  ddl: () => request('GET', '/api/admin/ddl'),
  ddlCreate: (name) => request('POST', `/api/admin/ddl/${name}/create`),
  ddlDrop: (name) => request('POST', `/api/admin/ddl/${name}/drop`),
  viewRows: (name) => request('GET', `/api/admin/views/${name}`),
}
