// Light and dark color themes. The choice is stored per browser; until the user
// picks one, the app follows the operating system setting. index.html applies the
// stored theme before the first paint, so a dark page never flashes white.
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useI18n } from './i18n/index.jsx'

export const THEME_KEY = 'dtm-theme'

const ThemeContext = createContext(null)
const media = () => window.matchMedia?.('(prefers-color-scheme: dark)')

function storedTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY)
    return t === 'light' || t === 'dark' ? t : null
  } catch {
    return null
  }
}

function systemTheme() {
  return media()?.matches ? 'dark' : 'light'
}

export function ThemeProvider({ children }) {
  const [chosen, setChosen] = useState(storedTheme)
  const [system, setSystem] = useState(systemTheme)
  const theme = chosen || system

  useEffect(() => {
    const m = media()
    if (!m) return
    const onChange = () => setSystem(systemTheme())
    m.addEventListener('change', onChange)
    return () => m.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    document.documentElement.setAttribute('data-bs-theme', theme)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#121416' : '#f4f2ed')
  }, [theme])

  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setChosen(next)
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      // Private mode: the choice lasts until the page closes.
    }
  }, [theme])

  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  return useContext(ThemeContext)
}

export function ThemeToggle({ className = '' }) {
  const { theme, toggle } = useTheme()
  const { t } = useI18n()
  const dark = theme === 'dark'
  const label = t(dark ? 'theme.light' : 'theme.dark')
  return (
    <button type="button" className={`theme-toggle ${className}`} onClick={toggle} aria-label={label} title={label}>
      <i className={`bi ${dark ? 'bi-sun' : 'bi-moon-stars'}`} aria-hidden="true" />
    </button>
  )
}
