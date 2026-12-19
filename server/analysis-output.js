import { calculateScore } from '../src/intelligence/scoring.js'
import { findDeadline } from '../src/intelligence/dates.js'
import { hasHedgedDeadline } from '../src/intelligence/rules.js'

export class ModelResponseError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ModelResponseError'
    this.status = 502
  }
}
const clean = value => typeof value === 'string' ? value.trim() : ''
const usable = (value, max = 2000) => typeof value === 'string' && Boolean(value.trim()) && value.length <= max
const normalized = value => clean(value).normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').toLowerCase()
const content = (value, max) => usable(value, max) && !/^(string|integer|number|boolean|null|undefined|summary|description)$/i.test(value.trim())
const plain = value => value && typeof value === 'object' && !Array.isArray(value)

function tokenized(value) {
  const text = clean(value).normalize('NFKC')
  const tokens = [...text.matchAll(/[\p{L}\p{M}]+(?:['’‘][\p{L}\p{M}]+)*|\p{N}+(?:[.,]\p{N}+)*/gu)]
    .map(m => ({ word: normalized(m[0]), start: m.index, end: m.index + m[0].length }))
  return { text, tokens }
}
function matchesQuote(segments, quote) {
  const ranges = []
  let joined = ''
  for (const segment of segments) {
    if (joined) joined += ' '
    const start = joined.length
    joined += segment.text.normalize('NFKC')
    ranges.push({ segment, start, end: joined.length })
  }
  const source = tokenized(joined)
  const needle = tokenized(quote).tokens
  if (!needle.length) return []
  const found = []
  for (let i = 0; i <= source.tokens.length - needle.length; i++) {
    if (!needle.every((t, j) => t.word === source.tokens[i + j].word)) continue
    const start = source.tokens[i].start
    let end = source.tokens[i + needle.length - 1].end
    const punctuation = /^[.!?।॥"'”’)\]]+/.exec(source.text.slice(end))
    if (punctuation) end += punctuation[0].length
    found.push({
      selected: ranges.filter(range => range.start < end && range.end > start).map(range => range.segment),
      quote: source.text.slice(start, end),
    })
    if (found.length === 2) break
  }
  return found
}
const includesWords = (text, phrase) => matchesQuote([{ id: 0, start: 0, text }], phrase).length > 0

export function normalizeAnalysis(raw, meeting, model) {
  if (!plain(raw) || !['summary', 'tasks', 'decisions', 'questions'].some(k => Object.hasOwn(raw, k))) {
    throw new ModelResponseError('Ollama returned an unreadable analysis. Your transcript can be saved or retried.')
  }
  const warnings = []
  const warn = message => { if (warnings.length < 100 && !warnings.includes(message)) warnings.push(message) }
  const byId = new Map(meeting.segments.map(s => [String(s.id), s]))
  const sourceFor = (row, label) => {
    const refs = Array.isArray(row.segmentIds) ? row.segmentIds : []
    const cited = [...new Set(refs.filter(id => typeof id === 'string' || Number.isSafeInteger(id)).map(String))]
      .map(id => byId.get(id)).filter(Boolean).sort((a, b) => a.start - b.start)
    const quote = usable(row.evidenceQuote, 12000) ? row.evidenceQuote : ''
    let found = quote ? matchesQuote(cited, quote) : []
    if (found.length !== 1) {
      found = quote ? matchesQuote(meeting.segments, quote) : []
      if (found.length === 1) warn(label + ' source references were repaired using a unique transcript match.')
    }
    if (found.length === 1) {
      const e = found[0]
      if (!refs.length || refs.some(id => !byId.has(String(id)))) warn(label + ' source references were repaired using a unique transcript match.')
      return { ...e, verified: true, segmentId: e.selected[0].id, timestamp: e.selected[0].start }
    }
    warn(label + ' has unverified source evidence and needs human review.')
    return {
      verified: false, selected: cited, quote: cited.map(s => s.text).join(' ').slice(0, 12000),
      segmentId: cited[0]?.id ?? null, timestamp: cited[0]?.start ?? null,
    }
  }
  const rows = key => {
    if (!Array.isArray(raw[key])) {
      warn('The model did not provide a valid ' + key + ' list. Review the transcript for missing items.')
      return []
    }
    if (raw[key].length > 100) warn('Only the first 100 ' + key + ' suggestions are shown. Review the transcript for additional items.')
    return raw[key].slice(0, 100)
  }
  let summaryNeedsRebuild = !content(raw.summary, 4000)
  if (summaryNeedsRebuild) warn('The summary was rebuilt from verified items because the model summary was missing or invalid.')
  const seen = new Set()
  const tasks = []
  for (const [i, row] of rows('tasks').entries()) {
    const label = 'Task suggestion ' + (i + 1)
    if (!plain(row) || !content(row.description, 1000)) {
      warn(label + ' was omitted because its description was missing or invalid.')
      summaryNeedsRebuild = true
      continue
    }
    const e = sourceFor(row, label)
    let owner = usable(row.owner, 100) ? row.owner.trim() : null
    let description = row.description.trim()
    if (owner) {
      const participant = meeting.participants.find(n => normalized(n) === normalized(owner))
      const explicit = e.verified && includesWords(e.quote, owner)
      const knownSpeaker = e.verified && participant && e.selected.some(s => normalized(s.speaker) === normalized(participant))
      if (!explicit && !knownSpeaker || /^(i|we|they|team|unassigned|unknown)$/i.test(owner)) {
        if (!/^(i|we|they|team|unassigned|unknown)$/i.test(owner)) summaryNeedsRebuild = true
        owner = null
        warn(label + ' owner could not be verified and was left unassigned.')
      } else owner = participant ?? owner
    } else if (row.owner != null && row.owner !== '') {
      warn(label + ' owner was invalid and was left unassigned.')
      summaryNeedsRebuild = true
    }
    let deadline = null
    let deadlineNote = ''
    if (row.deadlinePhrase != null && row.deadlinePhrase !== '') {
      if (!usable(row.deadlinePhrase, 200) || !e.verified || !includesWords(e.quote, row.deadlinePhrase)) {
        deadlineNote = 'The model deadline wording could not be verified. Check the supporting transcript and enter the date manually.'
        if (usable(row.deadlinePhrase, 200) && includesWords(description, row.deadlinePhrase) && e.verified) description = e.quote
      } else if (hasHedgedDeadline(e.quote)) {
        deadlineNote = 'The stated deadline is uncertain. Check the supporting transcript before setting a date.'
      } else {
        deadline = findDeadline(row.deadlinePhrase, meeting.date)
        if (!deadline) deadlineNote = 'The stated deadline could not be resolved to a calendar date. Enter it manually after checking the transcript.'
      }
      if (deadlineNote) summaryNeedsRebuild = true
    }
    if (!e.verified) { owner = null; deadline = null; summaryNeedsRebuild = true }
    const key = JSON.stringify([normalized(description), owner, e.segmentId, e.timestamp])
    if (seen.has(key)) { warn('A duplicate task suggestion was removed.'); continue }
    seen.add(key)
    tasks.push({
      id: 'task-' + (tasks.length + 1), description, owner, deadline,
      ...(deadlineNote ? { deadlineNote } : {}),
      status: 'pending', review: 'unreviewed',
      segmentId: e.segmentId, timestamp: e.timestamp,
      evidenceStatus: e.verified ? 'verified' : 'unverified',
      ...(e.quote ? { evidenceQuote: e.quote } : {}),
      ...(!e.verified ? { sourceNote: 'This suggestion could not be verified against its quoted source. Check the transcript, edit it if needed, then confirm or reject it. It is excluded from minutes, scores and reminders until confirmed.' } : {}),
    })
  }
  const suggestions = []
  const statements = key => {
    const items = []
    const used = new Set()
    for (const [i, row] of rows(key).entries()) {
      const label = (key === 'decisions' ? 'Decision' : 'Question') + ' suggestion ' + (i + 1)
      if (!plain(row) || !content(row.text, 2000)) {
        warn(label + ' was omitted because its text was missing or invalid.')
        summaryNeedsRebuild = true
        continue
      }
      const e = sourceFor(row, label)
      const dedupe = JSON.stringify([normalized(row.text), e.segmentId, e.timestamp])
      if (used.has(dedupe)) { warn('A duplicate ' + key + ' suggestion was removed.'); continue }
      used.add(dedupe)
      if (!e.verified) {
        summaryNeedsRebuild = true
        suggestions.push({
          kind: key === 'decisions' ? 'decision' : 'question', text: row.text.trim(),
          reason: 'The model quote could not be verified. This suggestion is not included in the verified lists or PDF minutes.',
          ...(e.quote ? { evidenceQuote: e.quote } : {}),
        })
        continue
      }
      items.push({ text: row.text.trim(), segmentId: e.segmentId, timestamp: e.timestamp, evidenceQuote: e.quote })
    }
    return items
  }
  const decisions = statements('decisions')
  const questions = statements('questions')
  const sourceText = normalized(meeting.segments.map(s => s.text + ' ' + (s.speaker ?? '')).join(' '))
  if (usable(raw.summary, 4000) && meeting.participants.some(n => includesWords(raw.summary, n) && !includesWords(sourceText, n))) summaryNeedsRebuild = true
  const included = tasks.filter(t => t.evidenceStatus !== 'unverified')
  const derived = [...decisions.map(d => d.text), ...included.map(t =>
    (t.owner ? t.owner + ' — ' : '') + t.description + (t.owner ? '' : ' (owner not specified)') + (t.deadline ? '. Due ' + t.deadline : ''),
  )].join('. ')
  const partial = warnings.length > 0 || summaryNeedsRebuild
  let summary = summaryNeedsRebuild || warnings.length
    ? derived || (questions.length ? 'Open questions remain for review.' : 'No verified items were extracted. Review the transcript and any flagged suggestions.')
    : raw.summary.trim()
  if (tasks.some(t => t.deadlineNote)) summary += '\n\nSome deadlines need review.'
  if (tasks.some(t => t.evidenceStatus === 'unverified') || suggestions.length) summary += '\n\nSome suggestions have unverified evidence and need review.'
  return {
    summary, tasks, decisions, questions, accountabilityScore: calculateScore(included),
    analysisMode: 'ollama', analysisModel: model, analysisState: partial ? 'partial' : 'complete',
    analysisWarnings: warnings, analysisSuggestions: suggestions,
  }
}
