import { isValidElement, createElement } from 'react'
import { describe, expect, it } from 'vitest'
import en from './en.js'
import tr from './tr.js'
import { getLanguage, translate } from './index.jsx'

describe('i18n', () => {
  it('defaults to English', () => {
    expect(getLanguage()).toBe('en')
  })

  it('has a Turkish message for every English key', () => {
    expect(Object.keys(tr).sort()).toEqual(Object.keys(en).sort())
  })

  it('keeps the same placeholders in both languages', () => {
    const names = (m) => [...JSON.stringify(m).matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort()
    for (const key of Object.keys(en)) {
      expect(new Set(names(tr[key])), key).toEqual(new Set(names(en[key])))
    }
  })

  it('fills placeholders and picks plural forms', () => {
    expect(translate('en', 'deadline.overdue', { count: 1 })).toBe('1 day overdue')
    expect(translate('en', 'deadline.overdue', { count: 3 })).toBe('3 days overdue')
    expect(translate('tr', 'deadline.overdue', { count: 3 })).toBe('3 gün gecikti')
    expect(translate('tr', 'board.moved', { id: 4, status: 'Tamamlandı' })).toBe('#4 → Tamamlandı')
  })

  it('returns nodes when a placeholder is an element', () => {
    const parts = translate('tr', 'activity.created', { who: 'Ali', task: createElement('button', null, '#4') })
    expect(Array.isArray(parts)).toBe(true)
    expect(parts.some((p) => isValidElement(p.props.children))).toBe(true)
  })

  it('falls back to English, then to the key', () => {
    expect(translate('xx', 'status.done')).toBe('Done')
    expect(translate('tr', 'no.such.key')).toBe('no.such.key')
  })
})
