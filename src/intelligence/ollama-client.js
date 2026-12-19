export async function analyzeWithOllama(meeting) {
  const response = await fetch('/api/analysis', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      reviewProtocol: 1, title: meeting.title, date: meeting.date,
      participants: meeting.participants, segments: meeting.segments,
    }),
    signal: AbortSignal.timeout(190000),
  }).catch(() => { throw new Error('Cannot reach local analysis. Keep the local app server and Ollama running.') })
  const result = await response.json().catch(() => { throw new Error('The local analysis endpoint is unavailable. Restart the app server.') })
  if (!response.ok) throw new Error(result.error || 'Local LLM analysis failed.')
  if (!result.analysis || result.analysis.analysisMode !== 'ollama' || typeof result.analysis.summary !== 'string' || ['tasks', 'decisions', 'questions'].some(key => !Array.isArray(result.analysis[key]))) throw new Error('Invalid local LLM response.')
  return result.analysis
}
