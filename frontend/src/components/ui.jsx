// Small shared pieces built on Bootstrap classes.
import { useEffect } from 'react'

export function Spinner({ className = '' }) {
  return (
    <div className={`d-flex justify-content-center py-4 ${className}`}>
      <div className="spinner-border text-primary" role="status">
        <span className="visually-hidden">Loading…</span>
      </div>
    </div>
  )
}

export function ErrorAlert({ error }) {
  if (!error) return null
  return (
    <div className="alert alert-danger d-flex align-items-start gap-2 py-2" role="alert">
      <i className="bi bi-exclamation-triangle-fill mt-1" />
      <div>{error.message || String(error)}</div>
    </div>
  )
}

export function EmptyState({ icon, title, children }) {
  return (
    <div className="text-center text-body-secondary py-5">
      <i className={`bi ${icon} display-6 d-block mb-2`} />
      <div className="fw-semibold text-body">{title}</div>
      <div className="small">{children}</div>
    </div>
  )
}

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      <div className="modal d-block" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="modal-title"
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="modal-dialog modal-dialog-centered">
          <div className="modal-content">
            <div className="modal-header">
              <h2 className="modal-title h5" id="modal-title">{title}</h2>
              <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
            </div>
            <div className="modal-body">{children}</div>
          </div>
        </div>
      </div>
      <div className="modal-backdrop show" />
    </>
  )
}

export function formatDate(value) {
  return new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}
