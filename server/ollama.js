import { normalizeAnalysis, ModelResponseError } from './analysis-output.js'
export { normalizeAnalysis } from './analysis-output.js'

import { analysisSchema, systemPrompt, validateMeeting } from './analysis-contract.js'
export { analysisSchema, systemPrompt, validateMeeting } from './analysis-contract.js'

export function createOllama({ fetcher = fetch, model = 'qwen3:4b', timeout = 180000 } = {}) {
  if (!/^[\w./:-]+$/.test(model) || /cloud/i.test(model)) throw new Error('Choose an installed local Ollama model.')
  const endpoint = 'http://127.0.0.1:11434'
  return {
    async status() {
      try {
        const response = await fetcher(endpoint + '/api/tags', { signal: AbortSignal.timeout(5000) })
        if (!response.ok) throw new Error('Unavailable')
        const data = await response.json()
        return { running: true, ready: Array.isArray(data.models) && data.models.some(m => m.name === model || m.model === model), model }
      } catch { return { running: false, ready: false, model } }
    },
    async analyze(value) {
      const meeting = validateMeeting(value)
      const expires = Date.now() + timeout
      for (let attempt = 0; attempt < 2; attempt++) {
        let response
        try {
          response = await fetcher(endpoint + '/api/chat', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model, stream: false, think: false, format: analysisSchema, keep_alive: '5m',
              options: { temperature: 0, num_ctx: 32768, num_predict: attempt ? 5000 : 3500 },
              messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: 'Analyze the meeting below. Fill the schema with actual meeting content. JSON schema\n' + JSON.stringify(analysisSchema) + '\nMeeting data\n' + JSON.stringify(meeting) + (attempt ? '\nThe previous response was unreadable or incomplete. Return one complete JSON object using the schema. Do not include commentary.' : '') },
              ],
            }),
            signal: AbortSignal.timeout(Math.max(1, expires - Date.now())),
          })
        } catch (e) {
          throw Object.assign(new Error(e.name === 'TimeoutError' || e.name === 'AbortError' ? 'Ollama timed out. Your transcript is retained so you can retry analysis.' : 'Cannot reach Ollama. Start it with ollama serve and retry analysis. Your transcript is retained.'), { status: 503 })
        }
        if (!response.ok) throw Object.assign(new Error(response.status === 404 ? 'The local model is missing. Run ollama pull ' + model : 'Ollama could not analyze this recording. Check the local model and retry analysis.'), { status: 503 })
        try {
          let body
          try { body = await response.json() } catch { throw new ModelResponseError('Ollama returned an unreadable response.') }
          if (body?.done !== true || body.done_reason === 'length') throw new ModelResponseError('Model output was incomplete.')
          let content = body.message?.content
          if (typeof content !== 'string' || content.length > 128000) throw new ModelResponseError('Ollama returned an invalid response.')
          content = content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1')
          let raw
          try { raw = JSON.parse(content) } catch { throw new ModelResponseError('Ollama returned invalid JSON.') }
          return normalizeAnalysis(raw, meeting, model)
        } catch (e) {
          if (!(e instanceof ModelResponseError)) throw e
          if (attempt || Date.now() >= expires) throw new ModelResponseError('Ollama returned unreadable or incomplete analysis after a retry. Your transcript is retained so you can save it or retry analysis.')
        }
      }
    },
  }
}

export function createOllamaMiddleware(options = {}) {
  const provider = createOllama(options)
  let active = false
  const middleware = async (req, res, next) => {
    const path = (req.url ?? '').split('?')[0]
    if (!['/api/analysis', '/api/llm/status'].includes(path)) return next()
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
      res.end(JSON.stringify(body))
    }
    try {
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return send(403, { error: 'Use the app from its own local address.' })
      if (path === '/api/llm/status' && req.method === 'GET') return send(200, await provider.status())
      if (path !== '/api/analysis' || req.method !== 'POST') return send(405, { error: 'Method not allowed.' })
      if (!(req.headers['content-type'] ?? '').startsWith('application/json')) return send(415, { error: 'Use JSON for analysis.' })
      if (active) return send(429, { error: 'Another meeting is being analyzed. Please wait.' })
      let size = 0
      const chunks = []
      for await (const chunk of req) {
        size += chunk.length
        if (size > 128000) return send(413, { error: 'Transcript request is too large.' })
        chunks.push(chunk)
      }
      let input
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return send(400, { error: 'Invalid JSON request.' }) }
      if (active) return send(429, { error: 'Another meeting is being analyzed. Please wait.' })
      active = true
      try {
        const analysis = await provider.analyze(input)
        // Older open tabs cannot display or persist evidence-review metadata.
        // Keep their results safe until the user can save and refresh.
        if (input.reviewProtocol !== 1) analysis.tasks = analysis.tasks.filter(t => t.evidenceStatus !== 'unverified')
        send(200, { analysis })
      } catch (error) {
        if (input?.reviewProtocol !== 1 && [502, 503].includes(error.status)) {
          // Old app code cannot retain a failed-analysis draft. Return an explicitly
          // unanalysed result so it can save its existing transcript before refresh.
          send(200, { analysis: {
            summary: 'Ollama could not complete the analysis. This meeting contains the transcript only. Save it before refreshing the app, then reopen it and retry analysis.',
            tasks: [], decisions: [], questions: [], accountabilityScore: null,
            analysisMode: 'ollama', analysisModel: options.model || 'qwen3:4b',
            analysisState: 'failed', analysisWarnings: [error.message], analysisSuggestions: [],
          } })
        } else throw error
      } finally { active = false }
    } catch (e) { send(e.status ?? 500, { error: e.status ? e.message : 'Local analysis failed. Please retry.' }) }
  }
  return middleware
}

export function ollamaPlugin(options = {}) {
  const middleware = createOllamaMiddleware(options)
  return {
    name: 'meetmind-local-ollama',
    configureServer(server) { server.middlewares.use(middleware) },
    configurePreviewServer(server) { server.middlewares.use(middleware) },
  }
}
