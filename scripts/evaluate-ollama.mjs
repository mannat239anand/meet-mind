// Optional real-model evaluation. These fictional inputs never ship in the app.
import { analysisCases as cases } from './analysis-fixtures.mjs'
import { createOllama } from '../server/ollama.js'
const provider = createOllama({ model: process.env.OLLAMA_MODEL || 'qwen3:4b' })
const status = await provider.status()
if (!status.ready) throw new Error('Start ollama serve and pull ' + status.model + ' before this evaluation.')

let failed = 0
for (const c of cases) {
  const started = Date.now()
  try {
    const segments = c.text.split(/(?<=[.!?])\s+/).map((text, i) => ({ id: i + 1, start: i * 5, text }))
    const row = await provider.analyze({ title: 'Fictional evaluation', date: '2026-12-19', participants: c.participants, segments })
    c.check(row)
    console.log('PASS', c.name, Math.round((Date.now() - started) / 1000) + 's')
    console.log(JSON.stringify({ summary: row.summary, tasks: row.tasks.map(({description,owner,deadline}) => ({description,owner,deadline})) }))
  } catch (e) { failed++; console.log('FAIL', c.name, e.message) }
}
console.log(cases.length - failed + '/' + cases.length + ' live-model evaluations passed')
if (failed) process.exitCode = 1
