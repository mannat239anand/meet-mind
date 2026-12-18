// Turns transcript segments into sentences while keeping the evidence
// (segment id + start time) so every result can be traced to the transcript.

export function cleanText(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

export function splitSentences(segments) {
  const sentences = []
  if (!Array.isArray(segments)) return sentences

  for (const segment of segments) {
    const clean = cleanText(segment?.text)
    if (!clean) continue

    // Split only after . ! ? that is followed by whitespace,
    // so "version 3.5" is not cut in half.
    for (const part of clean.split(/(?<=[.!?])\s+/)) {
      const text = part.trim()
      if (text) {
        sentences.push({
          segmentId: segment.id,
          timestamp: segment.start, // keep 0 as 0, never replace it
          text,
        })
      }
    }
  }
  return sentences
}