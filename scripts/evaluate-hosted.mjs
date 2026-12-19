// Explicit opt-in: sends fictional transcripts to the configured Groq Free account.
import { setTimeout as pause } from 'node:timers/promises'
import { createGroq } from '../server/groq.js'
import { loadServerEnv, hostedSettings } from '../server/env.js'
import { analysisCases } from './analysis-fixtures.mjs'
loadServerEnv()
const provider = createGroq(hostedSettings())
if (!provider.status().ready) throw new Error('Configure the server key and confirm the Groq Free plan before this optional evaluation.')
let failed = 0
for (let i = 0; i < analysisCases.length; i++) {
  // Pace calls to reduce shared Free-tier token-limit collisions.
  if (i) await pause(25000)
  const c = analysisCases[i]
  const input = {
    cloudConsent: true, title: 'Fictional evaluation', date: '2026-12-19', participants: c.participants,
    segments: c.text.split(/(?<=[.!?])\s+/).map((text, j) => ({ id: j + 1, start: j * 5, text })),
  }
  try {
    let row
    try { row = await provider.analyze(input) }
    catch (error) {
      // Evaluation-only retry after the provider's wait; production never auto-retries quota errors.
      if (error.status !== 429 || !error.retryAfter || error.retryAfter > 120) throw error
      console.log('Free quota cooldown. Waiting', error.retryAfter, 'seconds. No paid fallback.')
      await pause((error.retryAfter + 1) * 1000)
      row = await provider.analyze(input)
    }
    c.check(row)
    console.log('PASS', c.name)
    console.log(JSON.stringify({ summary: row.summary, tasks: row.tasks.map(({ description, owner, deadline }) => ({ description, owner, deadline })) }))
  } catch (error) { failed++; console.log('FAIL', c.name, error.message) }
}
console.log(analysisCases.length - failed + '/' + analysisCases.length + ' live hosted evaluations passed')
if (failed) process.exitCode = 1
