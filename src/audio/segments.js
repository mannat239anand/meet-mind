// Turn Whisper chunks into contract segments. Times are in seconds; 0 is valid.
export function buildSegments(chunks, duration = 0) {
  const segments = []
  for (const chunk of chunks ?? []) {
    const text = String(chunk?.text ?? '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    const [rawStart, rawEnd] = chunk.timestamp ?? []
    const start = Number.isFinite(rawStart) ? rawStart : (segments.at(-1)?.end ?? 0)
    const end = Number.isFinite(rawEnd) ? Math.max(rawEnd, start) : Math.max(duration, start)
    segments.push({ id: segments.length + 1, start, end, text })
  }
  return { segments, transcript: segments.map((s) => s.text).join(' ') }
}