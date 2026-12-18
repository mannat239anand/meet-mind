// Rules that classify a single sentence. Each returns true or false.

export function isQuestion(text) {
  const t = String(text ?? '').trim()
  if (!t) return false
  // A question mark is the clearest signal.
  if (t.endsWith('?')) return true
  // Speech-to-text often drops punctuation, so also catch sentences
  // that start with a question word or auxiliary verb.
  return /^(who|what|when|where|why|how|which|can|could|should|would|will|do|does|did|is|are|was|were)\b/i.test(t)
}
export function isNegated(text) {
  return /\b(not|never|cannot|no longer)\b|n't\b/i.test(String(text ?? ''))
}

export function isUncertain(text) {
  return /\b(maybe|perhaps|might|possibly|not sure|i think|we could)\b/i.test(String(text ?? ''))
}

// A commitment: someone says they or another person will do something.
// Questions, negations and uncertain wording are rejected first.
export function isCommitment(text) {
  const t = String(text ?? '').trim()
  if (!t) return false
  if (isQuestion(t) || isNegated(t) || isUncertain(t)) return false
  return /\b(\w+'ll|will|going to|has to|have to|need to|needs to|must|take care of|responsible for)\b/i.test(t)
}