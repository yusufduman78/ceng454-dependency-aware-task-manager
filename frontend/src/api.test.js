import { afterEach, describe, expect, it, vi } from 'vitest'
import { describeError, request } from './api.js'

describe('describeError', () => {
  it('returns a string detail as is', () => {
    expect(describeError('Project membership required', 'x')).toBe('Project membership required')
  })

  it('joins FastAPI validation errors with their field names', () => {
    const detail = [
      { loc: ['body', 'name'], msg: 'String should have at least 1 character', type: 'string_too_short' },
      { loc: ['body'], msg: 'Field required', type: 'missing' },
    ]
    expect(describeError(detail, 'x')).toBe('name: String should have at least 1 character; Field required')
  })

  it('falls back when there is no detail', () => {
    expect(describeError(undefined, 'Request failed')).toBe('Request failed')
  })
})

describe('request', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('keeps the cycle from a rejected dependency', async () => {
    const detail = {
      message: 'This dependency would create a circular chain of tasks',
      cycle: [{ task_id: 8, title: 'Audit' }, { task_id: 4, title: 'API' }, { task_id: 8, title: 'Audit' }],
    }
    vi.stubGlobal('localStorage', { getItem: () => null })
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ detail }), { status: 409, statusText: 'Conflict' }))
    const error = await request('POST', '/api/tasks/8/dependencies', { depends_on_task_id: 4 }).catch((e) => e)
    expect(error.status).toBe(409)
    expect(error.message).toBe(detail.message)
    expect(error.detail.cycle.map((t) => t.task_id)).toEqual([8, 4, 8])
  })
})
