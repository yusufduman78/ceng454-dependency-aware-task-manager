// Interface language: English by default, Turkish on request.
//
// `t(key, vars)` looks a message up in the current language and fills in
// `{name}` placeholders. A message can also be `{ one, other }`, chosen by
// `vars.count`. When a placeholder value is a React element, `t` returns an
// array of nodes instead of a string, so links and buttons can sit inside a
// translated sentence whose word order differs between languages.
import { createContext, Fragment, isValidElement, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import en from './en.js'
import tr from './tr.js'

const STORAGE_KEY = 'dtm.lang'
export const LANGUAGES = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'tr', label: 'Türkçe', short: 'TR' },
]
const MESSAGES = { en, tr }

function storedLanguage() {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY)
    return saved && MESSAGES[saved] ? saved : 'en'
  } catch {
    return 'en'
  }
}

let current = storedLanguage()

export const getLanguage = () => current

/** Locale for dates and numbers in the current language. */
export const getLocale = () => (current === 'tr' ? 'tr-TR' : 'en-GB')

function pick(message, vars) {
  if (message && typeof message === 'object') {
    return vars?.count === 1 && message.one !== undefined ? message.one : message.other
  }
  return message
}

export function translate(lang, key, vars) {
  const template = pick(MESSAGES[lang]?.[key] ?? en[key], vars)
  if (template === undefined) return key
  if (!vars) return template
  const values = Object.values(vars)
  if (!values.some((v) => isValidElement(v))) {
    return template.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m))
  }
  return template.split(/(\{\w+\})/g).filter(Boolean).map((part, i) => {
    const name = part.match(/^\{(\w+)\}$/)?.[1]
    const value = name && name in vars ? vars[name] : part
    return <Fragment key={i}>{value}</Fragment>
  })
}

export const t = (key, vars) => translate(current, key, vars)

const I18nContext = createContext(null)

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(current)

  const setLang = useCallback((next) => {
    if (!MESSAGES[next]) return
    current = next
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Private mode or storage disabled: the choice lasts for this visit.
    }
    setLangState(next)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const value = useMemo(() => ({ lang, setLang, t: (key, vars) => translate(lang, key, vars) }), [lang, setLang])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

/** Current language, a setter, and `t`. Components that show text call this so they re-render on a switch. */
export function useI18n() {
  return useContext(I18nContext) ?? { lang: current, setLang: () => {}, t }
}

/** A compact EN / TR switch. */
export function LanguageSwitch({ className = '', variant = 'light' }) {
  const { lang, setLang, t: tr } = useI18n()
  return (
    <div className={`btn-group btn-group-sm language-switch ${className}`} role="group" aria-label={tr('lang.switch')}>
      {LANGUAGES.map((l) => (
        <button
          key={l.code}
          type="button"
          lang={l.code}
          title={l.label}
          aria-pressed={lang === l.code}
          className={`btn ${lang === l.code ? `btn-${variant}` : `btn-outline-${variant}`}`}
          onClick={() => setLang(l.code)}
        >
          {l.short}
        </button>
      ))}
    </div>
  )
}
