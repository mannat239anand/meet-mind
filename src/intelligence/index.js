import { splitSentences } from './sentences.js'
import { isQuestion, isDecision, splitClauses, commitmentClauses, resolveOwner, addressedRequestOwner, hasHedgedDeadline } from './rules.js'
import { findDeadline } from './dates.js'
import { calculateScore } from './scoring.js'
import { isAnswered } from './answers.js'
import { isInstruction, isUncertainRequest, workClauses } from './english-work.js'
import { reportInsights, selectKeyPoints } from './report-insights.js'

export { calculateScore }

// Lowercase and strip punctuation so repeated sentences compare as equal.
function dedupeKey(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim()
}

// Extractive summary: up to 3 original sentences, decisions first,
// then commitments, shown in the order they were spoken.
function buildSummary(candidates) {
  const decisions = candidates.filter((c) => c.kind === 'decision')
  const commitments = candidates.filter((c) => c.kind === 'task')
  const seen = new Set()
  return [...decisions, ...commitments]
    .filter((c) => {
      const key = dedupeKey(c.text)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 3)
    .sort((a, b) => a.order - b.order)
    .map((c) => c.text)
    .join(' ')
}

// A hedged date ("maybe by Friday") is left empty for human review.
function deadlineFor(text, date) {
  return hasHedgedDeadline(text) ? null : findDeadline(text, date)
}

function discussionSummary(sentences) {
  const seen = new Set()
  const selected = []
  for (const sentence of sentences) {
    if (isQuestion(sentence.text) || !/\p{L}/u.test(sentence.text)) continue
    const key = dedupeKey(sentence.text)
    if (seen.has(key)) continue
    seen.add(key)
    selected.push(sentence.text)
    if (selected.length === 3) break
  }
  return selected.join(' ')
}

export function analyzeMeeting(meeting) {
  const sentences = splitSentences(meeting?.segments)
  const participants = meeting?.participants
  const date = meeting?.date

  const tasks = []
  const decisions = []
  const questionCandidates = []
  const candidates = []
  const seen = new Set()

  sentences.forEach((s, order) => {
    const normalized = dedupeKey(s.text)
    if (!normalized) return
    const speaker = String(s.speaker ?? '').trim().toLowerCase()
    const keyFor = (kind) => JSON.stringify([kind, speaker, normalized])

    const evidence = { segmentId: s.segmentId, timestamp: s.timestamp }

    const question = isQuestion(s.text)
    const requestOwner = addressedRequestOwner(s.text, participants)
    if (question && !requestOwner && !isUncertainRequest(s.text) && !seen.has(keyFor('question'))) {
      seen.add(keyFor('question'))
      questionCandidates.push({ text: s.text, ...evidence, order })
    }
    if (!question && !seen.has(keyFor('decision'))) {
      const confirmed = splitClauses(s.text).filter(isDecision)
      if (confirmed.length) {
        seen.add(keyFor('decision'))
        for (const text of confirmed) decisions.push({ text, ...evidence })
        candidates.push({ kind: 'decision', order, text: s.text })
      }
    }
    // Classify each clause once. An addressed obligation can also match
    // the general commitment rule, but it represents a single task.
    const clauses = question
      ? (requestOwner ? [{ text: s.text }] : [])
      : workClauses(s.text)
    let addedTask = false
    for (const part of clauses) {
      const clause = part.text
      const owner = addressedRequestOwner(clause, participants)
      if (isUncertainRequest(clause)) continue
      if (!owner && !isInstruction(clause) && (question || !commitmentClauses(clause, participants).length)) continue
      const taskKey = JSON.stringify(['task', speaker, dedupeKey(clause)])
      if (seen.has(taskKey)) continue
      seen.add(taskKey)
      tasks.push({
        id: `task-${tasks.length + 1}`,
        description: clause,
        owner: owner ?? resolveOwner(clause, participants, s.speaker) ??
          (part.continuation ? resolveOwner(part.original, participants, s.speaker) : null),
        deadline: deadlineFor(clause, date) ??
          (part.sharedDeadline ? deadlineFor(part.sharedDeadline, date) : null),
        status: 'pending',
        ...evidence,
      })
      addedTask = true
    }
    if (addedTask) {
      candidates.push({ kind: 'task', order, text: s.text })
    }
  })

  // Only questions nobody answered nearby are reported as open.
  const questions = questionCandidates
    .filter((q) => !isAnswered(q.order, sentences, participants, date))
    .map((q) => ({ text: q.text, segmentId: q.segmentId, timestamp: q.timestamp }))
  const keyPoints = selectKeyPoints(sentences, participants)
  const summaryCandidates = keyPoints.length
    ? [...keyPoints.slice(0, candidates.length ? 2 : 3).map((p) => ({ ...p, kind: 'decision' })),
      ...candidates.filter((c) => c.kind === 'decision').slice(0, 1),
      ...candidates.filter((c) => c.kind === 'task').slice(0, 1)]
    : candidates
  const summary = buildSummary(summaryCandidates) || discussionSummary(sentences)

  return {
    summary,
    tasks,
    decisions,
    questions,
    accountabilityScore: calculateScore(tasks),
  }
}

// Optional report data for consumers that can display review reasons.
export function buildReportInsights(meeting, analysis) {
  return reportInsights(meeting, analysis ?? analyzeMeeting(meeting))
}
