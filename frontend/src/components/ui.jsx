// Small shared UI pieces built on Bootstrap classes.
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useI18n } from '../i18n/index.jsx'
import { daysUntil, formatDate, priorityInfo, relativeDeadline, statusInfo } from '../lib/format.js'

export function Spinner({ className = '' }) {
  const { t } = useI18n()
  return (
    <div className={`d-flex justify-content-center py-4 ${className}`}>
      <div className="spinner-border text-primary" role="status">
        <span className="visually-hidden">{t('common.loading')}</span>
      </div>
    </div>
  )
}

// `cycleHref`, given the rejected cycle's task ids, links to the graph that highlights it.
export function ErrorAlert({ error, onClose, cycleHref }) {
  const { t } = useI18n()
  if (!error) return null
  const cycle = error.detail?.cycle
  return (
    <div className="alert alert-danger d-flex align-items-start gap-2 py-2" role="alert">
      <i className="bi bi-exclamation-triangle-fill mt-1" />
      <div className="flex-grow-1">
        <div>{error.message || String(error)}</div>
        {cycle && (
          <div className="small mt-1">
            {t('error.cycle')}{' '}
            {cycle.map((t, i) => (
              <span key={i}>
                {i > 0 && <i className="bi bi-arrow-right mx-1" />}
                <span className="fw-semibold">#{t.task_id}</span> {t.title}
              </span>
            ))}
            {cycleHref && (
              <Link className="alert-link ms-2 text-nowrap" to={cycleHref(cycle.map((t) => t.task_id))}>
                <i className="bi bi-diagram-3 me-1" />{t('common.showInGraph')}
              </Link>
            )}
          </div>
        )}
      </div>
      {onClose && <button type="button" className="btn-close btn-sm" aria-label={t('common.close')} onClick={onClose} />}
    </div>
  )
}

export function StatusBadge({ status }) {
  useI18n()
  const s = statusInfo(status)
  return (
    <span className={`badge rounded-pill text-bg-${s.color}`}>
      <i className={`bi ${s.icon} me-1`} />
      {s.label}
    </span>
  )
}

export function PriorityBadge({ priority }) {
  useI18n()
  const p = priorityInfo(priority)
  return <span className={`badge priority-badge priority-${p.value}`}>{p.label}</span>
}

export function DeadlineText({ deadline, status, className = '' }) {
  const { t } = useI18n()
  if (!deadline) return <span className={`text-body-tertiary ${className}`}>{t('deadline.none')}</span>
  const n = daysUntil(deadline)
  const tone = status === 'done' ? 'text-body-secondary' : n < 0 ? 'text-danger fw-semibold' : n <= 2 ? 'text-warning-emphasis' : 'text-body-secondary'
  return (
    <span className={`${tone} ${className}`} title={deadline}>
      <i className="bi bi-calendar-event me-1" />
      {status === 'done' ? formatDate(deadline) : relativeDeadline(deadline)}
    </span>
  )
}

export function Avatar({ name, size = 26 }) {
  if (!name) return null
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()
  let hash = 0
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 360
  return (
    <span
      className="avatar"
      title={name}
      style={{ width: size, height: size, fontSize: size * 0.42, background: `hsl(${hash} 55% 45%)` }}
    >
      {initials}
    </span>
  )
}

// Open modals, innermost last: only the top one reacts to Escape, and each
// level is stacked above the previous one (task detail -> confirmation).
const modalStack = []

export function Modal({ title, onClose, children, footer, size = '', centered = false }) {
  const [id] = useState(() => Symbol('modal'))
  const [depth] = useState(() => modalStack.length)
  const [opener] = useState(() => document.activeElement)
  const dialogRef = useRef(null)
  const lastFocus = useRef(null)
  const titleId = useId()
  const { t } = useI18n()
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    const dialog = dialogRef.current
    modalStack.push(id)
    document.body.classList.add('modal-open')
    if (!dialog.contains(document.activeElement)) {
      const initialFocus = lastFocus.current?.isConnected ? lastFocus.current : dialog
      initialFocus.focus({ preventScroll: true })
    }

    const onKey = (e) => {
      if (modalStack[modalStack.length - 1] !== id) return
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
      }
      if (e.key !== 'Tab') return

      const controls = Array.from(dialog.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]'))
        .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0)
      const edge = e.shiftKey ? controls[0] : controls[controls.length - 1]
      if (!controls.includes(document.activeElement) || document.activeElement === edge) {
        e.preventDefault()
        const next = (e.shiftKey ? controls[controls.length - 1] : controls[0]) || dialog
        next.focus({ preventScroll: true })
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      const i = modalStack.indexOf(id)
      const wasTop = i === modalStack.length - 1
      if (dialog.contains(document.activeElement)) lastFocus.current = document.activeElement
      if (i >= 0) modalStack.splice(i, 1)
      if (modalStack.length === 0) document.body.classList.remove('modal-open')
      if (wasTop && opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [id, opener])

  return (
    <>
      <div ref={dialogRef} className="modal d-block" tabIndex="-1" role="dialog" aria-modal="true" aria-labelledby={titleId} style={{ zIndex: 1055 + depth * 20 }}
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className={`modal-dialog modal-dialog-scrollable modal-dialog-enter ${centered ? 'modal-dialog-centered' : ''} ${size}`}>
          <div className="modal-content shadow">
            <div className="modal-header">
              <h5 id={titleId} className="modal-title">{title}</h5>
              <button type="button" className="btn-close" aria-label={t('common.close')} onClick={onClose} />
            </div>
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-footer">{footer}</div>}
          </div>
        </div>
      </div>
      <div className="modal-backdrop show" style={{ zIndex: 1050 + depth * 20 }} />
    </>
  )
}

export function EmptyState({ icon = 'bi-inbox', title, children }) {
  return (
    <div className="text-center text-body-secondary py-5">
      <i className={`bi ${icon} display-6 d-block mb-2 opacity-50`} />
      <div className="fw-semibold">{title}</div>
      {children && <div className="small mt-1">{children}</div>}
    </div>
  )
}

// Sets the browser tab title for the current page.
export function useTitle(title) {
  const { t } = useI18n()
  const appName = t('app.name')
  useEffect(() => {
    document.title = title ? `${title} · ${appName}` : appName
  }, [title, appName])
}

// Runs `handler` when `key` is pressed outside form fields and open dialogs.
export function useHotkey(key, handler) {
  const ref = useRef(handler)
  useEffect(() => {
    ref.current = handler
  })
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== key || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const t = e.target
      if (t instanceof HTMLElement && (t.isContentEditable || t.closest('input, textarea, select'))) return
      if (document.body.classList.contains('modal-open')) return
      e.preventDefault()
      ref.current(e)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [key])
}
