export async function analyzeWithHosted(meeting, { cloudConsent = false } = {}) {
  if (!cloudConsent) throw new Error('Confirm permission to send this transcript to the hosted provider.')
  const response = await fetch('/api/hosted-analysis', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      reviewProtocol: 1, cloudConsent: true,
      title: meeting.title, date: meeting.date, participants: meeting.participants, segments: meeting.segments,
    }),
    signal: AbortSignal.timeout(130000),
  }).catch(() => { throw new Error('The hosted analysis backend could not be reached. Your transcript is retained for saving or retrying.') })
  const result = await response.json().catch(() => { throw new Error('The hosted backend returned an unreadable response. Your transcript is retained.') })
  if (!response.ok) throw new Error(result.error || 'Hosted analysis failed. Your transcript is retained.')
  if (!result.analysis || result.analysis.analysisMode !== 'hosted' || typeof result.analysis.summary !== 'string' || ['tasks', 'decisions', 'questions'].some(k => !Array.isArray(result.analysis[k]))) throw new Error('The hosted analysis response was invalid. Your transcript is retained.')
  return result.analysis
}
