import { normalize } from './text.js'

// Rules that classify a single sentence. Each returns true or false.

export function isQuestion(text) {
  const t = normalize(text).trim()
  if (!t) return false
  // A question mark is the clearest signal.
  if (t.endsWith('?')) return true
  // Speech-to-text often drops punctuation, so also catch sentences
  // that start with a question word or auxiliary verb.
  return /^(who|what|when|where|why|how|which|can|could|should|would|will|do|does|did|is|are|was|were)\b/i.test(t)
}

export function isNegated(text) {
  return /\b(not|never|cannot|no longer)\b|n't\b/i.test(normalize(text))
}

export function isUncertain(text) {
  return /\b(maybe|perhaps|might|possibly|probably|could|not sure|i think)\b/i.test(normalize(text))
}

// A commitment: someone says they or another person will do something.
// Questions, negations and uncertain wording are rejected first.
// Clauses are split at ; but however although though whereas, at ", and",
// and at ", not", so negation or doubt in one clause cannot reject another.
const CLAUSE_BREAK =
  /\s*;\s*|\s*,?\s+(?:but|however|although|though|whereas)\s+|\s*,\s+(?=not\b)|\s*,\s+and\s+/i

const COMMIT_VERB =
  /\b(\w+'ll|will|going to|has to|have to|need to|needs to|must|take care of|responsible for)\b/i

// Splits the ORIGINAL text, so every clause is exact transcript wording.
export function splitClauses(text) {
  return String(text ?? '')
    .split(CLAUSE_BREAK)
    .map((c) => c.trim())
    .filter(Boolean)
}

// "if we get approval" makes a promise conditional, not confirmed.
export function isConditional(text) {
  return /\b(if|unless|provided that|as long as|in case|assuming)\b/i.test(normalize(text))
}

function isCommitmentClause(clause) {
  const c = normalize(clause)
  if (isNegated(c) || isUncertain(c) || isConditional(c)) return false
  return COMMIT_VERB.test(c)
}

// Returns every clause in the sentence that is a real commitment.
// Questions are rejected at the sentence level.
export function commitmentClauses(text) {
  if (isQuestion(text)) return []
  return splitClauses(text).filter(isCommitmentClause)
}

export function isCommitment(text) {
  return commitmentClauses(text).length > 0
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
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
  if (isQuestion(t) || isNegated(t) || isUncertain(t)) return false
  return /\b(we(\s+all)?|everyone|all|the team)\s+(have\s+)?(decided|agreed|approved|confirmed)\b|\b(it'?s|it is|that'?s|that is)\s+(decided|agreed|settled|final|approved)\b|\b(final\s+)?decision\s+is\b/i.test(t)
}