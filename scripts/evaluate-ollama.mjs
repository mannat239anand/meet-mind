// Optional real-model evaluation. These fictional inputs never ship in the app.
import assert from 'node:assert/strict'
import { createOllama } from '../server/ollama.js'
const provider = createOllama({ model: process.env.OLLAMA_MODEL || 'qwen3:4b' })
const status = await provider.status()
if (!status.ready) throw new Error('Start ollama serve and pull ' + status.model + ' before this evaluation.')
const cases = [
  {
    name: 'Named assignments embedded in discussion',
    text: "Hello, today we will discuss insulated bottles. We decided to use the C25 bottle. Rahul I want you to collect all product details and Neha I want you to check Rahul's report and then forward it by next Monday. Thank you.",
    participants: ['Rahul', 'Neha'],
    check(row) {
      assert.equal(row.tasks.length, 2)
      const rahul = row.tasks.find(t => t.owner === 'Rahul')
      const neha = row.tasks.find(t => t.owner === 'Neha')
      assert.ok(rahul && neha)
      assert.equal(rahul.deadline, null)
      assert.equal(neha.deadline, '2026-12-21')
      assert.match(rahul.description, /collect|gather|compile/i)
      assert.match(neha.description, /review|check/i)
      assert.match(neha.description, /forward|send/i)
      assert.match(row.summary, /Rahul/i)
      assert.match(row.summary, /Neha/i)
    },
  },
  {
    name: 'Different names and explicit dates',
    text: 'Asha will prepare the budget by December 22, 2026. Omar will send the slides by December 24, 2026. We decided to meet online.',
    participants: ['Asha', 'Omar'],
    check(row) {
      assert.equal(row.tasks.length, 2)
      assert.equal(row.tasks.find(t => t.owner === 'Asha')?.deadline, '2026-12-22')
      assert.equal(row.tasks.find(t => t.owner === 'Omar')?.deadline, '2026-12-24')
      assert.ok(row.decisions.length >= 1)
    },
  },
  {
    name: 'Unknown first-person speaker stays unassigned',
    text: "I'll draft the notes. We discussed the screen colours.",
    participants: ['Asha', 'Omar'],
    check(row) { assert.equal(row.tasks.length, 1); assert.equal(row.tasks[0].owner, null); assert.equal(row.tasks[0].deadline, null); assert.doesNotMatch(row.summary, /Asha|Omar/) },
  },
  {
    name: 'Product duration is not a deadline or assignment',
    text: 'Welcome everyone. Today we are going to discuss insulated bottles. The bottle keeps drinks cold for two hours. Thank you for attending.',
    participants: [],
    check(row) { assert.equal(row.tasks.length, 0); assert.equal(row.decisions.length, 0) },
  },
  {
    name: 'Separate deadlines and open questions',
    text: 'Priya will draft the proposal by Friday. Sanjay will review it, but no deadline was agreed for Sanjay. Who will approve the budget?',
    participants: ['Priya', 'Sanjay'],
    check(row) {
      assert.equal(row.tasks.length, 2)
      assert.equal(row.tasks.find(t => t.owner === 'Priya')?.deadline, '2026-12-25')
      assert.equal(row.tasks.find(t => t.owner === 'Sanjay')?.deadline, null)
      assert.equal(row.questions.length, 1)
    },
  },
]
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
