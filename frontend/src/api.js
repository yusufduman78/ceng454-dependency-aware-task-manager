// Thin fetch wrapper for the FastAPI backend. Vite forwards /api to the API in development.

const TOKEN_KEY = 'dtm.token'

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

let onUnauthorized = () => {}
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn
}

function storage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export const tokenStore = {
  get: () => storage()?.getItem(TOKEN_KEY) ?? null,
  set: (token) => storage()?.setItem(TOKEN_KEY, token),
  clear: () => storage()?.removeItem(TOKEN_KEY),
}

// FastAPI returns a string detail, or a list of {loc, msg} items for 422 responses.
export function describeError(detail, fallback) {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((d) => {
        const field = (d.loc || []).filter((p) => p !== 'body').join('.')
        return field ? `${field}: ${d.msg}` : d.msg
      })
      .join('; ')
  }
  return fallback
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
    throw new ApiError(0, 'Cannot reach the server. Is the backend running?')
  }

  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized()
    throw new ApiError(res.status, describeError(data?.detail, res.statusText || 'Request failed'))
  }
  return data
}

export const api = {
  register: (body) => request('POST', '/api/auth/register', body),
  login: (username, password) => request('POST', '/api/auth/login', { username, password }),
  logout: () => request('POST', '/api/auth/logout'),
  me: () => request('GET', '/api/auth/me'),
  projects: () => request('GET', '/api/projects'),
  createProject: (body) => request('POST', '/api/projects', body),
  project: (id) => request('GET', `/api/projects/${id}`),
  updateProject: (id, body) => request('PATCH', `/api/projects/${id}`, body),
  deleteProject: (id) => request('DELETE', `/api/projects/${id}`),
  members: (id) => request('GET', `/api/projects/${id}/members`),
  addMember: (id, username) => request('POST', `/api/projects/${id}/members`, { username }),
  removeMember: (id, userId) => request('DELETE', `/api/projects/${id}/members/${userId}`),
}
