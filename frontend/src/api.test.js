import { describe, expect, it } from 'vitest'
import { describeError } from './api.js'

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
