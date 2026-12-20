import {
  isQuestion, isNegated, isUncertain, isConditional, splitClauses, commitmentClauses,
  hasHedgedDeadline,
} from './rules.js'
import { normalize } from './text.js'

const VERBS = 'analy[sz]e|identify|prepare|share|upload|send|review|approve|complete|update|create|write|submit|schedule|book|organize|organise|coordinate|handle|check|fix|finalize|finalise|deliver|hold|plan|draft|publish|test|discuss'
const LEADS = '(?:(?:okay|ok|so|and|then|also|please|now)\\b[ ,]*)*'
const START = new RegExp('^' + LEADS + '(' + VERBS + ')\\b\\s+([\\p{L}][\\p{L}\\p{N}’\']*)', 'iu')
const SHARED = new RegExp('^' + LEADS + '(?:' + VERBS + ')\\s+and\\s+(' + VERBS + ')\\s+', 'iu')
const NON_OBJECT = /^(?:on|in|at|with|for|from|of|to|by|before|after|about|into|is|are|was|were|be|been|will|has|have|can|should|would|could|and|or)$/i
const GROUP = new RegExp('^' + LEADS + '(?:we|someone|somebody|everyone|the team)\\s+(?:need to|needs to|have to|has to|must)\\s+(?:' + VERBS + ')\\b\\s+', 'i')
const SUBJECT = /^[\p{L}]+(?:\s+[\p{L}]+)?\s+(?:will|must|needs? to|has to|have to)\b/iu

// A leading work verb needs a plausible object. Avoid common noun readings.
export function isInstruction(text) {
  const t = normalize(text).trim()
  const certainty = t.replace(/\b(?:maybe|perhaps|possibly|probably|hopefully|roughly|approximately|around)\s+(?=(?:by|on|before|until|next|this|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b)/gi, '')
  if (/[\u0900-\u097f]/.test(t) || isQuestion(t) || isNegated(t) ||
      isUncertain(certainty) || isConditional(t)) return false
  const shared = SHARED.exec(t)
  if (shared) return isInstruction(shared[1] + ' ' + t.slice(shared[0].length))
  const match = START.exec(t)
  if (!match || NON_OBJECT.test(match[2])) return false
  const tail = t.slice(match.index + match[0].length)
  if (/^\s+(?:is|are|was|were|will|has|have)\b/i.test(tail)) return false
  return !/^(?:the|a|an|this|that|these|those)$/i.test(match[2]) || /^\s+[\p{L}]/u.test(tail)
}

export function isUncertainRequest(text) {
  const t = normalize(text).trim()
  return /\b(?:can|could|would|will)\s+you\b|\bplease\b/i.test(t) &&
    (isConditional(t) || (!hasHedgedDeadline(t) &&
      /\b(?:maybe|perhaps|possibly|probably|not sure|might)\b/i.test(t)))
}

// Split coordinated actions only when the right side begins with a work
// verb or a new subject. Noun lists and shared objects stay together.
export function workClauses(text) {
  const result = []
  for (const clause of splitClauses(text)) {
    if (/[\u0900-\u097f]/.test(clause) || isConditional(clause) || isNegated(clause) ||
        (isUncertain(clause) && !hasHedgedDeadline(clause))) {
      result.push({ text: clause, continuation: false })
      continue
    }
    const parts = []
    let start = 0
    let sharedList = true
    for (const separator of clause.matchAll(/,\s*(?:and\s+)?|\s+and\s+/giu)) {
      const left = clause.slice(start, separator.index).trim()
      const right = clause.slice(separator.index + separator[0].length).trim()
      const initial = clause.slice(0, separator.index).trim()
      const listHead = isInstruction(initial) || GROUP.test(normalize(initial))
      const commaList = separator[0].includes(',') && commitmentClauses(initial).length > 0
      if ((listHead || commaList) && isInstruction(right)) {
        parts.push({ text: left, continuation: parts.length > 0 })
        start = separator.index + separator[0].length
      } else if (isInstruction(left) && SUBJECT.test(right)) {
        parts.push({ text: left, continuation: parts.length > 0 })
        start = separator.index + separator[0].length
        sharedList = false
      }
    }
    parts.push({ text: clause.slice(start).trim(), continuation: parts.length > 0 })
    const tail = parts.at(-1).text
    const sharedDeadline = sharedList && parts.length > 1 && /\b(?:by|before|until|due)\b/i.test(tail) ? tail : null
    result.push(...parts.map((part) => ({ ...part, original: clause, sharedDeadline })))
  }
  return result
}
