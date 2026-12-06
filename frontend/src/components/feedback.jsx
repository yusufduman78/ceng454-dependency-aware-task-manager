// App-wide confirmation dialog and toast notifications.
import { createContext, useCallback, useContext, useRef, useState } from 'react'
import { Modal } from './ui.jsx'

const ConfirmContext = createContext(null)
const ToastContext = createContext(null)

function ConfirmDialog({ options, onAnswer }) {
  const [typed, setTyped] = useState('')
  const { title, body, confirmLabel = 'Confirm', danger = false, requireText } = options
  const blocked = Boolean(requireText) && typed.trim() !== requireText
  return (
    <Modal
      title={title}
      centered
      onClose={() => onAnswer(false)}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={() => onAnswer(false)}>Cancel</button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            disabled={blocked}
            onClick={() => onAnswer(true)}
            autoFocus={!requireText}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="mb-0">{body}</div>
      {requireText && (
        <form onSubmit={(e) => { e.preventDefault(); if (!blocked) onAnswer(true) }}>
          <label className="form-label small mt-3" htmlFor="confirm-text">
            Type <strong>{requireText}</strong> to confirm
          </label>
          <input id="confirm-text" className="form-control" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
        </form>
      )}
    </Modal>
  )
}

export function FeedbackProvider({ children }) {
  const [dialog, setDialog] = useState(null)
  const [toasts, setToasts] = useState([])
  const nextId = useRef(1)

  const confirm = useCallback(
    (options) => new Promise((resolve) => setDialog({ options, resolve })),
    [],
  )

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), [])

  const toast = useCallback(
    (message, tone = 'success') => {
      const id = nextId.current++
      setToasts((t) => [...t.slice(-3), { id, message, tone }])
      setTimeout(() => dismiss(id), 3500)
    },
    [dismiss],
  )

  return (
    <ConfirmContext.Provider value={confirm}>
      <ToastContext.Provider value={toast}>
        {children}
        {dialog && (
          <ConfirmDialog
            options={dialog.options}
            onAnswer={(ok) => {
              dialog.resolve(ok)
              setDialog(null)
            }}
          />
        )}
        <div className="toast-container position-fixed bottom-0 end-0 p-3" style={{ zIndex: 2000 }} aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast show align-items-center border-0 text-bg-${t.tone}`} role="status">
              <div className="d-flex">
                <div className="toast-body">
                  <i className={`bi ${t.tone === 'success' ? 'bi-check-circle' : 'bi-info-circle'} me-2`} />
                  {t.message}
                </div>
                <button type="button" className="btn-close btn-close-white me-2 m-auto" aria-label="Close" onClick={() => dismiss(t.id)} />
              </div>
            </div>
          ))}
        </div>
      </ToastContext.Provider>
    </ConfirmContext.Provider>
  )
}

export const useConfirm = () => useContext(ConfirmContext)
export const useToast = () => useContext(ToastContext)
