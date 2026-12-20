import { useState } from 'react'

export default function ManualEditor({ meeting, onSave, onClose, disabled }) {
  const [draft, setDraft] = useState(() => structuredClone(meeting))
  const [participants, setParticipants] = useState(meeting.participants.join(', '))
  const [error, setError] = useState('')
  const update = (key, value) => setDraft(current => ({ ...current, [key]: value }))
  const updateRow = (key, index, patch) => update(key, draft[key].map((row, i) => i === index ? { ...row, ...patch } : row))
  const removeRow = (key, index) => update(key, draft[key].filter((_, i) => i !== index))
  const addRow = key => update(key, [...draft[key], key === 'tasks'
    ? { id: crypto.randomUUID(), description: '', owner: null, deadline: null, status: 'pending', review: 'unreviewed', segmentId: null, timestamp: null }
    : { text: '', segmentId: null, timestamp: null }])
  const submit = event => {
    event.preventDefault()
    const next = { ...draft, participants: participants.split(/[,\n]/).map(name => name.trim()).filter(Boolean),
      transcript: draft.segments.length ? draft.segments.map(segment => segment.text.trim()).join(' ') : draft.transcript }
    try { onSave(next); onClose() } catch (cause) { setError(cause.message) }
  }
  return <div className="mm-edit-backdrop" role="presentation">
    <section className="mm-edit-panel" role="dialog" aria-modal="true" aria-labelledby="mm-edit-heading">
      <form onSubmit={submit}>
        <header className="mm-edit-head"><div><p className="mm-edit-eyebrow">Manual review</p><h2 id="mm-edit-heading">Edit meeting details</h2></div><button type="button" className="mm-btn mm-btn-secondary" onClick={onClose}>Close</button></header>
        <div className="mm-edit-content">
          <p className="mm-hint">Correct the analysis before saving. Changes to transcript text update the saved transcript.</p>
          <section className="mm-edit-group"><h3>Meeting</h3><div className="mm-edit-grid"><label>Title<input value={draft.title} onChange={e => update('title', e.target.value)} required /></label><label>Date<input type="date" value={draft.date} onChange={e => update('date', e.target.value)} required /></label><label className="mm-edit-wide">Participants<input value={participants} onChange={e => setParticipants(e.target.value)} placeholder="Names separated by commas" /></label></div></section>
          <section className="mm-edit-group"><h3>Summary</h3><label>Meeting summary<textarea value={draft.summary} onChange={e => update('summary', e.target.value)} rows="4" /></label></section>
          <section className="mm-edit-group"><div className="mm-edit-section-head"><h3>Tasks</h3><button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" onClick={() => addRow('tasks')}>Add task</button></div>{draft.tasks.map((task, index) => <div className="mm-edit-row" key={task.id}><div className="mm-edit-section-head"><strong>Task {index + 1}</strong><button type="button" className="mm-btn mm-btn-ghost mm-btn-sm" onClick={() => removeRow('tasks', index)}>Remove</button></div><label>Description<textarea value={task.description} onChange={e => updateRow('tasks', index, { description: e.target.value })} required /></label><div className="mm-edit-grid"><label>Owner<input value={task.owner || ''} onChange={e => updateRow('tasks', index, { owner: e.target.value || null })} /></label><label>Deadline<input type="date" value={task.deadline || ''} onChange={e => updateRow('tasks', index, { deadline: e.target.value || null, deadlineNote: '' })} /></label><label>Status<select value={task.status} onChange={e => updateRow('tasks', index, { status: e.target.value })}><option value="pending">Pending</option><option value="done">Done</option></select></label><label>Review<select value={task.review || 'unreviewed'} onChange={e => updateRow('tasks', index, { review: e.target.value })}><option value="unreviewed">Unreviewed</option><option value="confirmed">Confirmed</option><option value="rejected">Rejected</option></select></label></div></div>)}</section>
          {['decisions', 'questions'].map(key => <section className="mm-edit-group" key={key}><div className="mm-edit-section-head"><h3>{key === 'decisions' ? 'Decisions' : 'Open questions'}</h3><button type="button" className="mm-btn mm-btn-secondary mm-btn-sm" onClick={() => addRow(key)}>Add {key === 'decisions' ? 'decision' : 'question'}</button></div>{draft[key].map((row, index) => <div className="mm-edit-row" key={index}><label>{key === 'decisions' ? 'Decision' : 'Question'}<textarea value={row.text} onChange={e => updateRow(key, index, { text: e.target.value })} required /></label><button type="button" className="mm-btn mm-btn-ghost mm-btn-sm" onClick={() => removeRow(key, index)}>Remove</button></div>)}</section>)}
          <section className="mm-edit-group"><h3>Transcript</h3>{draft.segments.map((segment, index) => <label key={segment.id}>Segment {index + 1} · {Math.floor(segment.start / 60)}:{String(Math.floor(segment.start % 60)).padStart(2, '0')}<textarea value={segment.text} onChange={e => updateRow('segments', index, { text: e.target.value })} required /></label>)}</section>
          {error && <p role="alert" className="mm-edit-error">{error}</p>}
        </div><footer className="mm-edit-foot"><button type="button" className="mm-btn mm-btn-secondary" onClick={onClose}>Cancel</button><button type="submit" className="mm-btn mm-btn-primary" disabled={disabled}>Apply edits</button></footer>
      </form>
    </section>
  </div>
}
