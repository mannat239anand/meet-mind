import { normalize } from './text.js'
import {
  isQuestion,
  isNegated,
  isUncertain,
  isFirstPerson,
  resolveOwner,
  findOwner,
  commitmentClauses,
  addressedRequestOwner,
} from './rules.js'
import { findDeadline } from './dates.js'

const LOOKAHEAD_SENTENCES = 3
const LOOKAHEAD_SECONDS = 30
const SHORT_ANSWER_WORDS = 3

const ANSWER_OPENER =
  /^(?:yes|yeah|yep|yup|no|nope|nah|sure|correct|exactly|absolutely|definitely|of course|agreed|not yet)\b/i
const WH_WORD = /\b(?:who|whom|whose|what|when|where|why|how|which)\b/i
const WHO = /\b(?:who|whom)\b/i
const WHEN = /\bwhen\b|\bwhat\s+(?:day|date)\b|\bby\s+when\b/i

const STOP_WORDS = new Set([
  'will', 'would', 'could', 'should', 'about', 'there', 'their', 'which', 'where', 'whom',
  'whose', 'what', 'when', 'that', 'this', 'with', 'have', 'from', 'they', 'them', 'your',
  'does', 'done', 'going', 'need', 'needs',
])

function wordCount(text) {
  return (normalize(text).match(/\p{L}+/gu) ?? []).length
}

// First four letters of each content word, so "booking" matches "book".
function contentStems(text) {
  return new Set(
    (normalize(text).toLowerCase().match(/\p{L}{4,}/gu) ?? [])
      .filter((w) => !STOP_WORDS.has(w))
      .map((w) => w.slice(0, 4))
  )
}

function sharesTopic(a, b) {
  const stems = contentStems(a)
  for (const stem of contentStems(b)) {
    if (stems.has(stem)) return true
  }
  return false
}

function withinTime(from, to) {
  if (typeof from === 'number' && typeof to === 'number') {
    return to - from <= LOOKAHEAD_SECONDS
  }
  return true
}

function answers(question, candidate, participants, date, speaker) {
  const q = normalize(question).trim()
  const c = normalize(candidate).trim()
  if (!c || isQuestion(c)) return false

  // Yes/no question: a short agreement or refusal answers it.
  if (!WH_WORD.test(q)) return ANSWER_OPENER.test(c)

  // Other questions: a real answer is short or about the same topic.
  if (wordCount(c) > SHORT_ANSWER_WORDS && !sharesTopic(q, c)) return false

  if (WHO.test(q)) {
    const owner = findOwner(c, participants)
    const named = owner !== null && (c.toLowerCase() === owner.toLowerCase() ||
      c.toLowerCase().startsWith(owner.toLowerCase() + ' ') ||
      c.toLowerCase().startsWith(owner.toLowerCase() + '.')) &&
      !isNegated(c) && !isUncertain(c)
    const promised = isFirstPerson(c) && resolveOwner(c, participants, speaker) !== null &&
      commitmentClauses(c, participants).length > 0
    return named || promised || addressedRequestOwner(c, participants) !== null
  }
  if (WHEN.test(q)) return findDeadline(c, date) !== null
  // Require a shared topic for explanatory answers. A short location or
  // reason can also answer a question without repeating its words.
  if (/^where\b/i.test(q)) return /^(?:at|in|on)\s+\S+/i.test(c) || sharesTopic(q, c)
  if (/^why\b/i.test(q)) return /^because\b\s+\S+/i.test(c) || sharesTopic(q, c)
  if (/^(?:what|which|how)\b/i.test(q)) return wordCount(c) >= 3 && sharesTopic(q, c)
  return false
}

// True when one of the next few sentences answers the question at `order`.
export function isAnswered(order, sentences, participants, date) {
  const question = sentences[order]
  if (!question) return false
  const last = Math.min(sentences.length - 1, order + LOOKAHEAD_SENTENCES)
  for (let i = order + 1; i <= last; i++) {
    const next = sentences[i]
    if (withinTime(question.timestamp, next.timestamp) && answers(question.text, next.text, participants, date, next.speaker)) {
      return true
    }
  }
  return false
}
