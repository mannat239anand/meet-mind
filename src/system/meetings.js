import { isIncludedTask } from './review.js'
// Keep calendar dates local. Converting midnight to UTC can shift an Indian deadline.
export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
}

const text = (value) => (typeof value === 'string' ? value.trim() : '')
function day(value) {
  if (!value) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || localDay(new Date(value + 'T12:00:00')) !== value)
    throw new Error('Use a valid calendar date in YYYY-MM-DD format.')
  return value
}

function id(value) {
  if (Number.isFinite(value) || text(value)) return value
  throw new Error('A meeting, task or segment is missing its ID.')
}

const seconds = (value) => (Number.isFinite(value) && value >= 0 ? value : 0)
const evidence = (row) => ({
  segmentId: row.segmentId == null ? null : id(row.segmentId),
  timestamp: row.timestamp === null ? null : seconds(row.timestamp),
  ...(text(row.evidenceQuote) ? { evidenceQuote: text(row.evidenceQuote) } : {}),
})

function taskFields(value) {
  const description = text(value.description)
  if (!description) throw new Error('Enter a task description.')
  return {
    description,
    owner: text(value.owner) || null,
    deadline: day(value.deadline),
    ...(text(value.deadlineNote) ? { deadlineNote: text(value.deadlineNote) } : {}),
    status: value.status === 'done' ? 'done' : 'pending',
    review: ['confirmed', 'rejected'].includes(value.review) ? value.review : 'unreviewed',
    ...(value.evidenceStatus === 'verified' || value.evidenceStatus === 'unverified' ? { evidenceStatus: value.evidenceStatus } : {}),
    ...(text(value.sourceNote) ? { sourceNote: text(value.sourceNote) } : {}),
  }
}

// Whitelist fields at the persistence boundary. Never spread a recorder or Blob into storage.
export function meetingRecord(m) {
  const title = text(m.title)
  if (!title || !m.date) throw new Error('Enter a meeting title and date.')
  const tasks = (m.tasks ?? []).map((t) => ({ id: id(t.id), ...taskFields(t), ...evidence(t) }))
  if (new Set(tasks.map((t) => t.id)).size !== tasks.length) throw new Error('Duplicate task IDs.')
  const statement = (row) => ({ text: text(row.text), ...evidence(row) })
  return {
    id: id(m.id),
    title,
    date: day(m.date),
    participants: (m.participants ?? []).map(text).filter(Boolean),
    language: text(m.language),
    duration: seconds(m.duration),
    transcript: text(m.transcript),
    summary: text(m.summary),
    analysisMode: ['ollama', 'hosted'].includes(m.analysisMode) ? m.analysisMode : 'local',
    analysisModel: text(m.analysisModel) || null,
    ...(['groq', 'ollama'].includes(m.analysisProvider) ? { analysisProvider: m.analysisProvider } : {}),
    ...(['complete', 'partial', 'failed'].includes(m.analysisState) ? { analysisState: m.analysisState } : {}),
    ...(Array.isArray(m.analysisWarnings) ? { analysisWarnings: m.analysisWarnings.filter(v => typeof v === 'string').slice(0, 100).map(v => v.slice(0, 1000)) } : {}),
    ...(Array.isArray(m.analysisSuggestions) ? { analysisSuggestions: m.analysisSuggestions.filter(v => v && ['decision', 'question'].includes(v.kind) && text(v.text)).slice(0, 200).map(v => ({
      kind: v.kind, text: text(v.text).slice(0, 2000), reason: text(v.reason).slice(0, 1000),
      ...(text(v.evidenceQuote) ? { evidenceQuote: text(v.evidenceQuote).slice(0, 12000) } : {}),
    })) } : {}),
    segments: (m.segments ?? []).map((s) => ({
      id: id(s.id),
      start: seconds(s.start),
      end: seconds(s.end),
      text: text(s.text),
      speaker: text(s.speaker) || null,
    })),
    decisions: (m.decisions ?? []).map((d) => ({
      ...statement(d),
      ...(d.replaces
        ? {
            replaces: {
              meetingId: id(d.replaces.meetingId),
              segmentId: id(d.replaces.segmentId),
            },
          }
        : {}),
    })),
    questions: (m.questions ?? []).map(statement),
    tasks,
    accountabilityScore: Number.isFinite(m.accountabilityScore) ? m.accountabilityScore : null,
  }
}

export function editTask(meeting, taskId, patch, calculateScore) {
  if (!meeting.tasks.some((t) => t.id === taskId)) throw new Error('Task not found.')
  const tasks = meeting.tasks.map((t) => {
    if (t.id !== taskId) return t
    const updated = { ...t, ...taskFields({ ...t, ...patch }) }
    if (Object.hasOwn(patch, 'deadline')) delete updated.deadlineNote
    return updated
  })
  return {
    ...meeting,
    tasks,
    summary: meeting.tasks.some(t => t.deadlineNote) && !tasks.some(t => t.deadlineNote)
      ? meeting.summary.replace(/\n\nSome deadlines need review\.$/, '')
      : meeting.summary,
    accountabilityScore: calculateScore(tasks.filter(isIncludedTask)),
  }
}

export function filterMeetings(history, { query = '', from = '', to = '' } = {}) {
  const term = query.trim().toLowerCase()
  return history.filter(
    (m) =>
      m.title.toLowerCase().includes(term) && (!from || m.date >= from) && (!to || m.date <= to),
  )
}

export function dashboard(history, today = localDay()) {
  const tasks = history.flatMap((m) =>
    m.tasks
      .filter(isIncludedTask)
      .map((t) => ({
        ...t,
        meetingId: m.id,
        meetingTitle: m.title,
        overdue: t.status !== 'done' && !!t.deadline && t.deadline < today,
      })),
  )
  const pending = tasks.filter((t) => t.status !== 'done')
  const reminders = pending
    .filter((t) => t.deadline && t.deadline <= today)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
  const decisions = history.flatMap((m) =>
    m.decisions.map((d) => ({
      ...d,
      meetingId: m.id,
      date: m.date,
      meetingTitle: m.title,
    })),
  )
  // Only explicit links count as changes. Similar words alone do not imply a reversal.
  const changes = decisions
    .filter((d) => d.replaces)
    .map((current) => ({
      current,
      previous:
        decisions.find(
          (d) =>
            d.meetingId === current.replaces.meetingId &&
            d.segmentId === current.replaces.segmentId,
        ) ?? null,
    }))
  return {
    tasks,
    pending,
    reminders,
    changes,
    decisions,
    totals: {
      meetings: history.length,
      seconds: history.reduce((sum, m) => sum + m.duration, 0),
      tasks: tasks.length,
      completed: tasks.length - pending.length,
      pending: pending.length,
      overdue: reminders.filter((t) => t.overdue).length,
      decisions: decisions.length,
    },
  }
}
