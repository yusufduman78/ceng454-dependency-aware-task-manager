import { useState } from 'react'
import { api } from '../api.js'
import { PRIORITIES } from '../lib/format.js'
import { useConfirm } from './feedback.jsx'
import { ErrorAlert, Modal } from './ui.jsx'

export default function TaskFormModal({ project, tasks, onClose, onSaved }) {
  const [form, setForm] = useState({
    title: '', description: '', priority: 'medium', assignee_id: '', deadline: '', estimated_days: 1,
  })
  const [prereqs, setPrereqs] = useState([])
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const confirm = useConfirm()
  const dirty = form.title.trim() || form.description.trim() || prereqs.length > 0

  // Escape, the close button, or a click outside would otherwise drop what was typed.
  async function closeSafely() {
    if (dirty && !(await confirm({ title: 'Discard this task?', body: 'The new task has not been created yet.', confirmLabel: 'Discard', danger: true }))) return
    onClose()
  }

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const t = await api.createTask(project.project_id, {
        ...form,
        assignee_id: form.assignee_id ? Number(form.assignee_id) : null,
        deadline: form.deadline || null,
        estimated_days: Number(form.estimated_days),
        depends_on: prereqs,
      })
      onSaved(t)
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  const toggle = (id) => setPrereqs((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  return (
    <Modal title="New task" onClose={closeSafely} size="modal-lg">
      <form onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="row g-3">
          <div className="col-12">
            <label className="form-label" htmlFor="ttitle">Title</label>
            <input id="ttitle" className="form-control" required autoFocus maxLength={200} value={form.title} onChange={set('title')} />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="tdesc">Description</label>
            <textarea id="tdesc" className="form-control" rows={2} value={form.description} onChange={set('description')} />
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label" htmlFor="tprio">Priority</label>
            <select id="tprio" className="form-select" value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label" htmlFor="tassignee">Assignee</label>
            <select id="tassignee" className="form-select" value={form.assignee_id} onChange={set('assignee_id')}>
              <option value="">Unassigned</option>
              {project.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
            </select>
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label" htmlFor="tdeadline">Deadline</label>
            <input id="tdeadline" type="date" className="form-control" value={form.deadline} onChange={set('deadline')} />
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label" htmlFor="test">Estimate (days)</label>
            <input id="test" type="number" min={1} max={365} className="form-control" required value={form.estimated_days} onChange={set('estimated_days')} />
          </div>
          <div className="col-12">
            <label className="form-label">Prerequisites <span className="text-body-secondary small">(this task cannot start until they are done)</span></label>
            {tasks.length === 0 ? (
              <div className="small text-body-secondary">No other tasks yet.</div>
            ) : (
              <div className="prereq-picker border rounded p-2">
                {tasks.map((t) => (
                  <div className="form-check" key={t.task_id}>
                    <input className="form-check-input" type="checkbox" id={`pre-${t.task_id}`}
                      checked={prereqs.includes(t.task_id)} onChange={() => toggle(t.task_id)} />
                    <label className="form-check-label small" htmlFor={`pre-${t.task_id}`}>
                      <span className="text-body-secondary">#{t.task_id}</span> {t.title}
                      {t.status === 'done' && <i className="bi bi-check-circle-fill text-success ms-1" />}
                    </label>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="d-flex justify-content-end gap-2 mt-4">
          <button type="button" className="btn btn-light" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>Create task</button>
        </div>
      </form>
    </Modal>
  )
}
