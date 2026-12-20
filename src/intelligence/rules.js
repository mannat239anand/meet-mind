import { normalize } from './text.js'
import {
  hasHindi, hindiQuestion, hindiDecision, hindiCommitment, hindiRequestOwner,
  hindiOwner, hindiUncertain, hindiHedgedDate, splitHindiClauses, sameHindiName,
} from './hindi.js'

// Rules that classify a single sentence. Each returns true or false.

const WH_START = /^(who|whom|whose|what|when|where|why|how|which)\b/i
const AUX_START = /^(can|could|should|would|will|do|does|did|is|are|was|were)\b/i
// "When the review ends I will..." is a statement: pronoun + modal.
const PRONOUN_MODAL = /\b(i|we|you|they|he|she)(?:'ll|\s+(?:will|can|must|should|would))\b/i

export function isQuestion(text) {
  const t = normalize(text).trim()
  if (!t) return false
  if (hindiQuestion(t)) return true
  // Punctuation from the transcriber is trusted when it is present.
  if (t.endsWith('?')) return true
  if (/[.!\u0964\u0965]["')\]]*$/.test(t)) return false
  // Unpunctuated text: use word patterns.
  if (/^(do|does)\s+not\b|^(don't|doesn't)\b/i.test(t)) return false
  if (WH_START.test(t)) {
    if (t.includes(',')) return false
    if (PRONOUN_MODAL.test(t)) return false
    return true
  }
  // "Will Smith will email..." starts with a name, not a question.
  if (/^will\b/i.test(t) && /\bwill\b/i.test(t.slice(4))) return false
  return AUX_START.test(t)
}

export function isNegated(text) {
  return /\b(not|never|cannot|no longer)\b|n't\b/i.test(normalize(text))
}

export function isUncertain(text) {
  return /\b(maybe|perhaps|might|possibly|probably|could|not sure|i think)\b/i.test(normalize(text))
}

// "if we get approval" makes a promise conditional, not confirmed.
export function isConditional(text) {
  return /\b(if|unless|provided that|as long as|in case|assuming)\b/i.test(normalize(text))
}

// Clauses are split at ; but however although though whereas, at ", and",
// and at ", not", so negation or doubt in one clause cannot reject another.
const CLAUSE_BREAK =
  /\s*;\s*|\s*,?\s+(?:but|however|although|though|whereas)\s+|\s*,\s+(?=not\b)/iu
const ACTION_MARKER = /\b(?:will|must|needs? to|has to|have to|is going to|responsible for)\b|\b(?:i|we|he|she|they)'ll\b/i
const STARTS_ACTION = /^(?:[\p{L}]+(?:\s+[\p{L}]+)?\s+(?:will|must|needs? to|has to|have to|is going to)\b|(?:i|we|he|she|they)'ll\b|please\b)/iu

// Splits the ORIGINAL text, so every clause is exact transcript wording.
export function splitClauses(text) {
  return String(text ?? '')
    .split(CLAUSE_BREAK)
    .flatMap((part) => {
      const clauses = []
      let start = 0
      for (const match of part.matchAll(/\s*,?\s+and\s+/giu)) {
        const left = part.slice(start, match.index)
        const right = part.slice(match.index + match[0].length)
        const agreement = /\b(?:decided|agreed|confirmed|approved)\s+to\s+\S+/i.test(normalize(left))
        if ((ACTION_MARKER.test(normalize(left)) || agreement) && STARTS_ACTION.test(normalize(right))) {
          clauses.push(left)
          start = match.index + match[0].length
        }
      }
      clauses.push(part.slice(start))
      return clauses
    })
    .flatMap(splitHindiClauses)
    .map((c) => c.trim())
    .filter(Boolean)
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function mentionsParticipant(text, participants) {
  return (Array.isArray(participants) ? participants : []).some((n) => {
    const name = normalize(n).trim()
    return name !== '' && new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i').test(text)
  })
}

// Obligations are always actionable. Future markers need extra checks.
const OBLIGATION = /\b(has to|have to|need to|needs to|must|take care of|responsible for)\b/i
const FUTURE = /\b(\w+'ll|will|going to)\b/i
const ADVERBS =
  /^(?:(?:definitely|also|then|now|soon|just|still|first|really|certainly|personally|surely|again|already)\s+)+/i
const PEOPLE =
  /\b(team|group|committee|department|staff|everyone|everybody|someone|anyone|client|customer|vendor|manager|lead|designer|developer|engineer|intern|mentor|organizers?|owner|board)s?\b/i

// "will" can be a promise or just a prediction about the world.
function isActionableFuture(c, participants) {
  const m = FUTURE.exec(c)
  if (!m) return false
  const marker = m[1].toLowerCase()
  const stem = marker.endsWith("'ll") ? m[1].slice(0, -3) : ''
  const after = c.slice(m.index + m[0].length).trim().replace(ADVERBS, '')

  // "going to Delhi" is movement; "going to send" is a plan.
  if (marker === 'going to') {
    if (/^(be|the|a|an|my|our|your|his|her|their|this|that|these|those)\b/i.test(after)) return false
    if (/^[A-Z]/.test(after)) return false
  }
  // States and events, not actions: "will be", "will rain", "will happen".
  if (/^(be|being|been|rain|snow|cost|happen|occur|become|remain|take place)\b/i.test(after)) return false

  // Things cannot promise: "The meeting will..." or "Next Friday will...".
  const subject = (c.slice(0, m.index) + stem).trim()
  if (/^(the|this|that|these|those|next|last|it|there)\b/i.test(subject)) {
    return PEOPLE.test(subject) || mentionsParticipant(subject, participants)
  }
  return true
}

// A hedge word right before a date ("maybe by Friday") doubts the DATE,
// not the promise. Hedges anywhere else still make the clause uncertain.
const HEDGE = '(?:maybe|perhaps|possibly|probably|hopefully|roughly|approximately|around)'
const TIME_START =
  '(?:by|on|before|until|within|next|this|tomorrow|today|tonight|end\\s+of|monday|tuesday|wednesday|thursday|friday|saturday|sunday)'
const HEDGED_DATE = new RegExp(`\\b${HEDGE}\\s+(?=${TIME_START}\\b)`, 'gi')

// True when the text hedges its date. Used to leave the deadline empty for review.
export function hasHedgedDeadline(text) {
  return hindiHedgedDate(text) || new RegExp(HEDGED_DATE.source, 'i').test(normalize(text))
}

function isCommitmentClause(clause, participants) {
  const c = normalize(clause).replace(HEDGED_DATE, '')
  if (hindiUncertain(c)) return false
  if (hindiCommitment(c)) return true
  if (isNegated(c) || isUncertain(c) || isConditional(c)) return false
  if (OBLIGATION.test(c)) return true
  return isActionableFuture(c, participants)
}

// Returns every clause in the sentence that is a real commitment.
// Questions are rejected at the sentence level.
export function commitmentClauses(text, participants) {
  if (isQuestion(text)) return []
  return splitClauses(text).filter((c) => isCommitmentClause(c, participants))
}

export function isCommitment(text, participants) {
  return commitmentClauses(text, participants).length > 0
}

// Returns the one participant named in the sentence, or null.
// Longest names are checked first so "Ravi Kumar" is not read as "Ravi".
export function findOwner(text, participants) {
  const names = (Array.isArray(participants) ? participants : [])
    .map((n) => normalize(n).trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)

  let remaining = normalize(text)
  const found = []
  for (const name of names) {
    const re = new RegExp(`\\b${escapeRegExp(name)}\\b`, 'i')
    if (re.test(remaining)) {
      found.push(name)
      remaining = remaining.replace(new RegExp(`\\b${escapeRegExp(name)}\\b`, 'ig'), ' ')
    }
  }
  return found.length === 1 ? found[0] : null
}

// A confirmed decision needs explicit agreement wording.
// Questions, negation and uncertain wording are rejected first, so an
// unconfirmed proposal ("Maybe we should...") never becomes a decision.
export function isDecision(text) {
  const t = normalize(text).trim()
  if (!t) return false
  if (hindiUncertain(t)) return false
  if (hindiDecision(t)) return true
  if (isQuestion(t) || isNegated(t) || isUncertain(t)) return false
  // A hypothetical premise can contain agreement words without asserting it.
  if (/^(?:(?:what|even)\s+)?(?:if|unless|suppose|supposing|imagine|assuming)\b/i.test(t) ||
      /\b(?:would|might|could|may)\s+(?:have\s+)?(?:decide|agree|approve|confirm|decided|agreed|approved|confirmed)\b/i.test(t)) return false
  return /\b(we(\s+all)?|everyone|all|the team)\s+(?:also\s+)?(have\s+)?(decided|agreed|approved|confirmed)\b|\b(it'?s|it is|that'?s|that is)\s+(decided|agreed|settled|final|approved)\b|\b(final\s+)?decision\s+is\b/i.test(t)
}
const FILLER = /^(?:(?:ok|okay|so|well|and|then|yes|yeah|sure|right|alright)\b[\s,]*)*/i

// True when the clause is a first-person singular promise: "I will...", "I'll...".
export function isFirstPerson(text) {
  const c = normalize(text).trim().replace(FILLER, '')
  return /^i(?=\s|'|,|$)/i.test(c)
}

// The participant whose name exactly matches the speaker label, or null.
function participantForSpeaker(speaker, participants) {
  const s = normalize(speaker).trim().toLowerCase()
  if (!s || /^(?:speaker|participant|unknown|guest)(?:\s*[-#:]?\s*\d+)?$/i.test(s)) return null
  const matches = (Array.isArray(participants) ? participants : [])
    .map((n) => normalize(n).trim())
    .filter((n) => n !== '' && sameHindiName(n, s))
  return new Set(matches).size === 1 ? matches[0] : null
}

// First-person promises belong to the speaker (if they are a known participant).
// Everything else uses the participant named in the clause. Never guess.
export function resolveOwner(clause, participants, speaker) {
  // Remove an introductory phrase or agreement prefix before finding the subject.
  const c = normalize(clause).trim().replace(FILLER, '')
    .replace(/^.*?\b(?:agreed|decided|confirmed|approved)\s+that\s+/i, '')
    .replace(/^.*?,\s*/, '')
  if (isFirstPerson(c)) return participantForSpeaker(speaker, participants)
  if (hasHindi(c) && hindiCommitment(c)) {
    const owner = hindiOwner(c, participants, participantForSpeaker(speaker, participants))
    if (owner) return owner
  }
  const subject = /^(.*?)(?=\s+(?:will|must|has to|have to|needs? to|is going to|is responsible for|should)\b|'ll\b)/i.exec(c)
  if (!subject) return null
  const names = (Array.isArray(participants) ? participants : [])
    .map((n) => normalize(n).trim()).filter(Boolean).sort((a, b) => b.length - a.length)
  const prefix = subject[1].replace(/^(?:the\s+)?(?:new hire\s+)?/i, '').trim()
  return names.find((name) => name.toLowerCase() === prefix.toLowerCase()) ?? null
}
const REQUEST =
  /^(?:(?:can|could|will|would)\s+you(?:\s+please)?|please|you\s+(?:need\s+to|have\s+to|must|should))\s+(\S.*)$/i
const NOT_A_TASK = /^(?:please\s+)?(?:hear|see|understand|repeat|explain|clarify)\b/i

// If the sentence asks a named participant to do something
// ("Riya, can you send the report?", "Riya, please send it."),
// returns that participant's name. Otherwise null. Never guesses.
export function addressedRequestOwner(text, participants) {
  const t = normalize(text).trim().replace(FILLER, '')
  const names = (Array.isArray(participants) ? participants : [])
    .map((n) => normalize(n).trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)

  for (const name of names) {
    const m = new RegExp(`^${escapeRegExp(name)}(?=$|[\\s,])[\\s,]*(.*)$`, 'is').exec(t)
    if (!m) continue
    const request = REQUEST.exec(m[1])
    if (!request) continue
    if (NOT_A_TASK.test(request[1]) || isNegated(m[1]) || isConditional(m[1])) continue
    return name
  }
  return hindiRequestOwner(text, participants)
}
