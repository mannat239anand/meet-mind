import { splitSentences } from './sentences.js'
import { isQuestion, isDecision, commitmentClauses, resolveOwner, addressedRequestOwner, hasHedgedDeadline } from './rules.js'
import { findDeadline } from './dates.js'
import { calculateScore } from './scoring.js'
import { isAnswered } from './answers.js'

export { calculateScore }

// Lowercase and strip punctuation so repeated sentences compare as equal.
function dedupeKey(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim()
}

// Extractive summary: up to 3 original sentences, decisions first,
// then commitments, shown in the order they were spoken.
function buildSummary(candidates) {
  const decisions = candidates.filter((c) => c.kind === 'decision')
  const commitments = candidates.filter((c) => c.kind === 'task')
  return [...decisions, ...commitments]
    .slice(0, 3)
    .sort((a, b) => a.order - b.order)
    .map((c) => c.text)
    .join(' ')
}

// A hedged date ("maybe by Friday") is left empty for human review.
function deadlineFor(text, date) {
  return hasHedgedDeadline(text) ? null : findDeadline(text, date)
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
    const key = dedupeKey(s.text)
    if (!key || seen.has(key)) return

    const evidence = { segmentId: s.segmentId, timestamp: s.timestamp }

        const requestOwner = addressedRequestOwner(s.text, participants)

    if (requestOwner) {
      seen.add(key)
      tasks.push({
        id: `task-${tasks.length + 1}`,
        description: s.text,
        owner: requestOwner,
        deadline: deadlineFor(s.text, date),
        status: 'pending',
        ...evidence,
      })
      candidates.push({ kind: 'task', order, text: s.text })
    } else if (isQuestion(s.text)) {
      seen.add(key)
      questionCandidates.push({ text: s.text, ...evidence, order })
    } else if (isDecision(s.text)) {
      seen.add(key)
      decisions.push({ text: s.text, ...evidence })
      candidates.push({ kind: 'decision', order, text: s.text })
        } else {
      const clauses = commitmentClauses(s.text, participants)
      if (clauses.length > 0) {
        seen.add(key)
        for (const clause of clauses) {
          tasks.push({
            id: `task-${tasks.length + 1}`,
            description: clause,
            owner: resolveOwner(clause, participants, s.speaker),
            deadline: deadlineFor(clause, date),
            status: 'pending',
            ...evidence,
          })
        }
        candidates.push({ kind: 'task', order, text: s.text })
      }
    }
  })

    // Only questions nobody answered nearby are reported as open.
  const questions = questionCandidates
    .filter((q) => !isAnswered(q.order, sentences, participants, date))
    .map((q) => ({ text: q.text, segmentId: q.segmentId, timestamp: q.timestamp }))
    
  return {
    summary: buildSummary(candidates),
    tasks,
    decisions,
    questions,
    accountabilityScore: calculateScore(tasks),
  }
}