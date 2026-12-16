import { useState } from 'react'
import { api } from '../api.js'
import { PRIORITIES } from '../lib/format.js'
import { useI18n } from '../i18n/index.jsx'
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
  const { t } = useI18n()
  const dirty = form.title.trim() || form.description.trim() || prereqs.length > 0

  // Escape, the close button, or a click outside would otherwise drop what was typed.
  async function closeSafely() {
    if (dirty && !(await confirm({ title: t('taskForm.discardTitle'), body: t('taskForm.discardBody'), confirmLabel: t('common.discard'), danger: true }))) return
    onClose()
  }

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const created = await api.createTask(project.project_id, {
        ...form,
        assignee_id: form.assignee_id ? Number(form.assignee_id) : null,
        deadline: form.deadline || null,
        estimated_days: Number(form.estimated_days),
        depends_on: prereqs,
      })
      onSaved(created)
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  const toggle = (id) => setPrereqs((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  return (
    <Modal title={t('taskForm.title')} onClose={closeSafely} size="modal-lg">
      <form onSubmit={submit}>
        <ErrorAlert error={error} />
        <div className="row g-3">
          <div className="col-12">
            <label className="form-label" htmlFor="ttitle">{t('common.title')}</label>
            <input id="ttitle" className="form-control" required autoFocus maxLength={200} value={form.title} onChange={set('title')} />
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="tdesc">{t('common.description')}</label>
            <textarea id="tdesc" className="form-control" rows={2} value={form.description} onChange={set('description')} />
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label" htmlFor="tprio">{t('common.priority')}</label>
            <select id="tprio" className="form-select" value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label" htmlFor="tassignee">{t('common.assignee')}</label>
            <select id="tassignee" className="form-select" value={form.assignee_id} onChange={set('assignee_id')}>
              <option value="">{t('common.unassigned')}</option>
              {project.members.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name}</option>)}
            </select>
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label" htmlFor="tdeadline">{t('common.deadline')}</label>
            <input id="tdeadline" type="date" className="form-control" value={form.deadline} onChange={set('deadline')} />
          </div>
          <div className="col-6 col-md-3">
            <label className="form-label" htmlFor="test">{t('common.estimateDays')}</label>
            <input id="test" type="number" min={1} max={365} className="form-control" required value={form.estimated_days} onChange={set('estimated_days')} />
          </div>
          <div className="col-12">
            <label className="form-label">{t('taskForm.prerequisites')} <span className="text-body-secondary small">{t('taskForm.prereqHint')}</span></label>
            {tasks.length === 0 ? (
              <div className="small text-body-secondary">{t('taskForm.noTasks')}</div>
            ) : (
              <div className="prereq-picker border rounded p-2">
                {tasks.map((task) => (
                  <div className="form-check" key={task.task_id}>
                    <input className="form-check-input" type="checkbox" id={`pre-${task.task_id}`}
                      checked={prereqs.includes(task.task_id)} onChange={() => toggle(task.task_id)} />
                    <label className="form-check-label small" htmlFor={`pre-${task.task_id}`}>
                      <span className="text-body-secondary">#{task.task_id}</span> {task.title}
                      {task.status === 'done' && <i className="bi bi-check-circle-fill text-success ms-1" />}
                    </label>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="d-flex justify-content-end gap-2 mt-4">
          <button type="button" className="btn btn-light" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" disabled={busy}>{t('taskForm.create')}</button>
        </div>
      </form>
    </Modal>
  )
}
