import { normalize } from './text.js'
import {
  isQuestion,
  isNegated,
  isUncertain,
  isFirstPerson,
  resolveOwner,
  commitmentClauses,
  addressedRequestOwner,
} from './rules.js'
import { findDeadline } from './dates.js'
import { hasHindi, hindiWords, hindiQuestionKind, hindiSharesTopic, hindiUncertain, hindiHedgedDate, sameHindiName } from './hindi.js'

const LOOKAHEAD_SENTENCES = 3
const LOOKAHEAD_SECONDS = 30
const SHORT_ANSWER_WORDS = 3

const ANSWER_OPENER =
  /^(?:yes|yeah|yep|yup|no|nope|nah|sure|correct|exactly|absolutely|definitely|of course|agreed|not yet)\b/i
const WH_WORD = /^(?:who|whom|whose|what|when|where|why|how|which|by\s+when)\b/i
const WHO = /^(?:who|whom)\b/i
const WHEN = /^(?:when|what\s+(?:day|date)|by\s+when)\b/i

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

function hindiAnswer(q, c, participants, date) {
  const kind = hindiQuestionKind(q) ??
    (/^who\b/i.test(q) ? 'who' : /^when\b/i.test(q) ? 'when' :
      /^where\b/i.test(q) ? 'where' : /^why\b/i.test(q) ? 'why' :
        WH_WORD.test(q) ? null : 'yesno')
  const words = hindiWords(c)
  if (isUncertain(c)) return false
  if (kind === 'yesno') {
    const response = words.filter((w) => !/^(?:ji|जी)$/.test(w))
    const opener = /^(?:haan|han|ha|हाँ|हां|nahi|nahin|नहीं|नही|yes|no)$/
    return opener.test(response[0] ?? '') &&
      (response.length === 1 || hindiSharesTopic(q, c))
  }
  if (hindiUncertain(c) || hindiHedgedDate(c) || isNegated(c)) return false
  if (kind === 'when') return findDeadline(c, date) !== null &&
    (words.length <= 3 || hindiSharesTopic(q, c))
  if (kind === 'where') return /(?:\b(?:mein|par)\b|में|पर)/i.test(c) || hindiSharesTopic(q, c)
  if (kind === 'who') {
    const bare = words.join(' ')
    return (Array.isArray(participants) ? participants : []).some((name) =>
      sameHindiName(name, bare)) || hindiSharesTopic(q, c) &&
      (Array.isArray(participants) ? participants : []).some((name) =>
        sameHindiName(name, words.slice(0, hindiWords(name).length).join(' ')))
  }
  return hindiSharesTopic(q, c)
}

function answers(question, candidate, participants, date, speaker) {
  const q = normalize(question).trim()
  const c = normalize(candidate).trim()
  if (!c || isQuestion(c)) return false
  if (hasHindi(q) || hasHindi(c)) return hindiAnswer(q, c, participants, date)

  // A bare yes or no answers the immediately preceding question. A
  // longer response must refer to the same topic.
  if (!WH_WORD.test(q)) {
    if (!ANSWER_OPENER.test(c) || isUncertain(c)) return false
    const bare = /^(?:yes|yeah|yep|yup|no|nope|nah|sure|correct|exactly|absolutely|definitely|of course|agreed|not yet)(?:[,.! ]+(?:it|that|they|we|is|are|was|were|do|did|will|has|have|not|yet))*[,.! ]*$/i
    return bare.test(c) || sharesTopic(q, c)
  }

  if (isNegated(c) || isUncertain(c) || /^(?:no|nope|nah|not)\b/i.test(c)) return false

  if (WHO.test(q)) {
    const named = (Array.isArray(participants) ? participants : []).some((value) => {
      const name = normalize(value).trim().toLowerCase()
      const response = c.toLowerCase()
      if (!name) return false
      const bare = response.replace(/[.!]+$/, '') === name
      const subject = response.startsWith(name + ' ')
      return bare || (subject && sharesTopic(q, c))
    })
    const promised = isFirstPerson(c) && resolveOwner(c, participants, speaker) !== null &&
      commitmentClauses(c, participants).length > 0 &&
      (wordCount(c) <= SHORT_ANSWER_WORDS || sharesTopic(q, c))
    return named || promised || addressedRequestOwner(c, participants) !== null
  }
  if (WHEN.test(q)) {
    const standalone = /^(?:on|by|before|after|next|this|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d)\b/i.test(c)
    return (standalone && wordCount(c) <= 4 || sharesTopic(q, c)) && findDeadline(c, date) !== null
  }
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
    // An intervening question starts a new exchange.
    if (isQuestion(next.text)) break
    if (withinTime(question.timestamp, next.timestamp) && answers(question.text, next.text, participants, date, next.speaker)) {
      return true
    }
  }
  return false
}
