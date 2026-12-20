import { splitSentences } from './sentences.js'
import {
  isQuestion, isDecision, isNegated, isUncertain, isConditional,
  commitmentClauses, addressedRequestOwner, hasHedgedDeadline,
} from './rules.js'
import { isInstruction, isUncertainRequest, workClauses } from './english-work.js'
import { isAnswered } from './answers.js'
import { calculateScore } from './scoring.js'

const STOP = new Set(('a an the and or but we i you he she they it this that these those ' +
  'to of on in at for from with by is are was were be been have has had will would ' +
  'need needs must can could should our your their so okay then also please now ' +
  'someone everyone something everything just really').split(' '))
const FILLER = /^(?:okay|ok|so|well|let'?s (?:start|begin|move)|we (?:can|should) (?:start|begin))\b/i

function words(text) {
  return String(text ?? '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
}

function content(text) {
  return words(text).filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
}

// Rank a small number of distinct discussion sentences by information
// content, then restore spoken order. Each point retains its source.
export function selectKeyPoints(sentences, participants) {
  const seen = new Set()
  const best = []
  sentences.forEach((s, order) => {
    const t = s.text
    if (FILLER.test(t) || isQuestion(t) || isDecision(t) || isInstruction(t) ||
        isNegated(t) || isUncertain(t) || isConditional(t) ||
        addressedRequestOwner(t, participants) || commitmentClauses(t, participants).length) return
    const key = words(t).join(' ')
    if (!key || seen.has(key)) return
    seen.add(key)
    const score = new Set(content(t)).size
    if (score < 2) return
    best.push({ text: t, segmentId: s.segmentId, timestamp: s.timestamp, order, score })
    best.sort((a, b) => b.score - a.score || a.order - b.order)
    if (best.length > 3) best.pop()
  })
  return best.sort((a, b) => a.order - b.order)
    .map(({ text, segmentId, timestamp, order }) => ({ text, segmentId, timestamp, order }))
}

function topics(sentences, participants) {
  const names = new Set((Array.isArray(participants) ? participants : []).flatMap(words))
  const counts = new Map()
  for (const s of sentences) {
    for (const word of new Set(content(s.text))) {
      if (!names.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1)
    }
  }
  return [...counts].filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([word]) => word)
}

export function reportInsights(meeting, analysis) {
  const sentences = splitSentences(meeting?.segments)
  const tasks = (analysis?.tasks ?? []).filter((t) => t.review !== 'rejected')
  const participants = meeting?.participants
  const participantsListed = (Array.isArray(participants) ? participants : [])
    .some((name) => typeof name === 'string' && name.trim())
  const counts = {
    decisions: (analysis?.decisions ?? []).length,
    tasks: tasks.length,
    tasksWithOwner: tasks.filter((t) => calculateScore([{ owner: t.owner }]) === 50).length,
    tasksWithDeadline: tasks.filter((t) => calculateScore([{ deadline: t.deadline }]) === 50).length,
    openQuestions: (analysis?.questions ?? []).length,
  }
  const reviewItems = []
  const sources = new Map()
  for (const s of sentences) {
    if (!sources.has(s.segmentId)) sources.set(s.segmentId, [])
    sources.get(s.segmentId).push(s)
  }
  for (const task of tasks) {
    const reasons = []
    if (calculateScore([{ owner: task.owner }]) !== 50) reasons.push('no_owner')
    if (calculateScore([{ deadline: task.deadline }]) !== 50) reasons.push('no_deadline')
    if (hasHedgedDeadline(task.description)) reasons.push('deadline_hedged')
    const source = (sources.get(task.segmentId) ?? []).find((s) => s.timestamp === task.timestamp &&
      s.text.includes(task.description))
    const part = source && workClauses(source.text).find((p) => p.text === task.description)
    if (isInstruction(task.description) && (!part?.continuation || isInstruction(part.original)))
      reasons.push('from_instruction')
    if (addressedRequestOwner(task.description, participants) &&
        (!source || !isAnswered(sentences.indexOf(source), sentences, participants, meeting?.date)))
      reasons.push('request_not_accepted')
    if (reasons.length) reviewItems.push({
      taskId: task.id, segmentId: task.segmentId, timestamp: task.timestamp,
      text: task.description, reasons,
    })
  }
  for (const s of sentences) {
    const reasons = []
    if (isConditional(s.text) && /\b(?:will|must|needs? to|has to|have to)\b/i.test(s.text))
      reasons.push('conditional_promise_dropped')
    if (isUncertainRequest(s.text)) reasons.push('request_not_accepted')
    if (reasons.length) reviewItems.push({
      taskId: null, segmentId: s.segmentId, timestamp: s.timestamp, text: s.text, reasons,
    })
  }
  return {
    counts, participantsListed,
    keyPoints: selectKeyPoints(sentences, participants)
      .map(({ text, segmentId, timestamp }) => ({ text, segmentId, timestamp })),
    topics: topics(sentences, participants), reviewItems,
  }
}
