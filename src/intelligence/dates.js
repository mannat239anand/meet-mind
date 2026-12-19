import * as chrono from 'chrono-node'
import { hindiDeadline } from './hindi.js'

function pad(n) {
  return String(n).padStart(2, '0')
}

// Local calendar day as YYYY-MM-DD. Never use toISOString() here:
// it converts to UTC and can shift the day.
function formatLocal(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// Returns a YYYY-MM-DD deadline found in the text, or null.
// meetingDate is the meeting's local date in YYYY-MM-DD.
export function findDeadline(text, meetingDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(meetingDate ?? ''))
  if (!m) return null

  // Noon local time keeps the reference safely inside the same day.
  const reference = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0)
  if (formatLocal(reference) !== meetingDate) return null
  const localHindiDate = hindiDeadline(text, reference)
  if (localHindiDate) return localHindiDate

  const results = chrono.en.parse(String(text ?? ''), reference, { forwardDate: true })
  if (results.length === 0) return null

  // Prefer a date attached to a deadline marker over a contextual date
  // ("After Monday's review, send the notes by Friday").
  const source = String(text ?? '')
  const explicit = results.find((result) =>
    /\b(?:by|before|until|due(?:\s+(?:on|by|for))?|deadline(?:\s+(?:is|on|by))?)\s*$/i
      .test(source.slice(0, result.index))
  )
  const start = (explicit ?? results[0]).start
  // A time on its own ("at 3pm") is not a deadline day.
  const hasDay = start.isCertain('day') || start.isCertain('weekday') || start.isCertain('month')
  if (!hasDay) return null

  return formatLocal(start.date())
}
