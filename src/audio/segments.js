function normalizeText(text) {
  return String(text ?? '').replace(/\s+/gu, ' ').trim()
}

function dedupeKey(text) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
}

function words(text) {
  return [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)]
}

function overlaps(left, right) {
  return left.start < right.end && right.start < left.end
}

function trimRepeatedPrefix(previousText, text) {
  const previousWords = words(previousText)
  const currentWords = words(text)
  const maxOverlap = Math.min(previousWords.length, currentWords.length)

  for (let length = maxOverlap; length >= 2; length -= 1) {
    const matches = previousWords
      .slice(-length)
      .every((word, index) => dedupeKey(word[0]) === dedupeKey(currentWords[index][0]))
    if (!matches) continue
    if (length === currentWords.length) return ''

    return text
      .slice(currentWords[length - 1].index + currentWords[length - 1][0].length)
      .replace(/^[\p{P}\p{S}\s]+/u, '')
      .trim()
  }

  return text
}

// Turn Whisper chunks into contract segments. Times are in seconds; 0 is valid.
export function buildSegments(chunks, duration = 0) {
  const safeDuration = Number.isFinite(duration) ? Math.max(0, duration) : 0
  const hasDuration = safeDuration > 0
  let previousEnd = 0
  const candidates = []

  for (const [index, chunk] of (chunks ?? []).entries()) {
    const text = normalizeText(chunk?.text)
    if (!text) continue

    const [rawStart, rawEnd] = Array.isArray(chunk?.timestamp) ? chunk.timestamp : []
    const rawStartTime = Number.isFinite(rawStart) ? Math.max(0, rawStart) : previousEnd
    const start = hasDuration ? Math.min(safeDuration, rawStartTime) : rawStartTime
    const rawEndTime = Number.isFinite(rawEnd)
      ? Math.max(start, Math.max(0, rawEnd))
      : Math.max(start, safeDuration)
    const end = hasDuration ? Math.min(safeDuration, rawEndTime) : rawEndTime
    previousEnd = end

    candidates.push({
      start,
      end,
      text,
      speaker: typeof chunk?.speaker === 'string' || chunk?.speaker === null ? chunk.speaker : null,
      index,
    })
  }

  candidates.sort((a, b) => a.start - b.start || a.end - b.end || a.index - b.index)

  const segments = []
  for (const candidate of candidates) {
    const overlapping = segments.filter((segment) => overlaps(segment, candidate))
    const key = dedupeKey(candidate.text)
    if (overlapping.some((segment) => dedupeKey(segment.text) === key)) continue

    let text = candidate.text
    for (const prior of [...overlapping].reverse()) {
      text = trimRepeatedPrefix(prior.text, text)
      if (!text) break
    }
    if (!text) continue

    segments.push({
      id: segments.length + 1,
      start: candidate.start,
      end: candidate.end,
      text,
      speaker: candidate.speaker,
    })
  }

  return { segments, transcript: segments.map((segment) => segment.text).join(' ') }
}
