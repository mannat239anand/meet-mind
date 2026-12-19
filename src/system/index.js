import { clear, createStore, delMany, get, getMany, keys, setMany } from 'idb-keyval'
import { filterMeetings, meetingRecord } from './meetings.js'

const store = createStore('meetmind', 'meetings')
const recordKey = (id) => 'meeting:' + JSON.stringify(id)
const pdfKey = (id) => 'pdf:' + JSON.stringify(id)

async function makePDF(meeting, options) {
  const { renderMinutes } = await import('./minutes.js')
  return renderMinutes(meeting, options)
}

export async function saveMeeting(meeting) {
  const row = { ...meetingRecord(meeting), updatedAt: Date.now() }
  const pdf = await makePDF(row)
  // One transaction keeps the saved document and its source in sync, even on quota errors.
  await setMany(
    [
      [recordKey(row.id), row],
      [pdfKey(row.id), pdf],
    ],
    store,
  )
  return row
}

export async function listMeetings(filters) {
  const ids = (await keys(store)).filter((key) => key.startsWith('meeting:'))
  const rows = await getMany(ids, store)
  return filterMeetings(rows.filter(Boolean), filters).sort(
    (a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt,
  )
}

export async function deleteMeeting(id) {
  await delMany([recordKey(id), pdfKey(id)], store)
}

export async function clearMeetings() {
  await clear(store)
}

export async function archivedPDF(id) {
  const pdf = await get(pdfKey(id), store)
  if (!pdf) throw new Error('No saved PDF. Save the meeting first.')
  return pdf
}

export function filename(meeting) {
  const title = meeting.title
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, '')
    .trim()
    .slice(0, 96)
  return meeting.date + '-' + (title || 'MeetMind') + '.pdf'
}

export function downloadPDF(blob, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

export async function exportMeeting(meeting, options) {
  const row = meetingRecord(meeting)
  const pdf = await makePDF(row, options)
  downloadPDF(pdf, filename(row))
  return pdf
}
