import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createOllama, normalizeAnalysis, validateMeeting, ollamaPlugin } from './ollama.js'

const meeting = {
  title: 'Product review', date: '2026-12-19', participants: ['Rahul', 'Neha'],
  segments: [
    { id: 1, start: 0, text: 'We will discuss thermal bottles.' },
    { id: 2, start: 4, text: 'Rahul I want you to collect all product details.' },
    { id: 3, start: 8, text: "Neha I want you to check Rahul's report and forward it by next Monday." },
  ],
}
const result = () => ({
  summary: "Rahul will collect product details. Neha will review and forward Rahul's report by next Monday.",
  tasks: [
    { description: 'Collect product details', owner: 'Rahul', deadlinePhrase: null, segmentIds: [2], evidenceQuote: meeting.segments[1].text },
    { description: "Review and forward Rahul's report", owner: 'Neha', deadlinePhrase: 'next Monday', segmentIds: [3], evidenceQuote: meeting.segments[2].text },
  ],
  decisions: [], questions: [],
})
test('Ollama validation resolves dates from the meeting and preserves ownership and evidence', () => {
  const row = normalizeAnalysis(result(), validateMeeting(meeting), 'test-model')
  assert.equal(row.tasks[0].owner, 'Rahul')
  assert.equal(row.tasks[0].deadline, null)
  assert.equal(row.tasks[1].owner, 'Neha')
  assert.equal(row.tasks[1].deadline, '2026-12-21')
  assert.equal(row.tasks[1].segmentId, 3)
  assert.equal(row.tasks[1].timestamp, 8)
  assert.equal(row.accountabilityScore, 75)
  assert.equal(row.analysisMode, 'ollama')
  assert.equal(row.analysisModel, 'test-model')
})
test('Ollama rejects unsupported quotes and invalid source structures', () => {
  for (const mutate of [
    r => { r.tasks[0].evidenceQuote = 'Invented evidence' },
    r => { r.tasks[0].segmentIds = [99] },
    r => { r.summary = '' },
    r => { r.questions = null },
  ]) {
    const raw = result()
    mutate(raw)
    assert.throws(() => normalizeAnalysis(raw, meeting, 'test'), /model|owner|deadline|source/i)
  }
})
test('Ollama request boundary strips audio and rejects malformed and oversized meetings', () => {
  const clean = validateMeeting({ ...meeting, audio: new Blob(['private']), secret: 'unused' })
  assert.ok(!('audio' in clean))
  assert.ok(!('secret' in clean))
  for (const patch of [
    { date: '2026-02-30' }, { participants: null }, { segments: [] },
    { segments: [meeting.segments[0], meeting.segments[0]] },
    { segments: [{ id: 1, start: 0, text: 'x'.repeat(24001) }] },
  ]) assert.throws(() => validateMeeting({ ...meeting, ...patch }))
})
test('local Ollama sends only normalized text with a grounded schema and disabled thinking', async () => {
  let request
  const provider = createOllama({
    model: 'test:4b',
    fetcher: async (url, options) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/chat')
      request = JSON.parse(options.body)
      return Response.json({ done: true, done_reason: 'stop', message: { content: JSON.stringify(result()) } })
    },
  })
  const row = await provider.analyze({ ...meeting, audio: 'private-audio-marker' })
  assert.equal(row.tasks.length, 2)
  assert.equal(request.think, false)
  assert.equal(request.stream, false)
  assert.ok(request.format.properties.tasks)
  assert.ok(!JSON.stringify(request).includes('private-audio-marker'))
})
test('Ollama errors never return fabricated or rule-based fallback results', async () => {
  const missing = createOllama({ fetcher: async () => new Response('', { status: 404 }) })
  await assert.rejects(missing.analyze(meeting), /model is missing/)
  const incomplete = createOllama({ fetcher: async () => Response.json({ done: true, done_reason: 'length' }) })
  await assert.rejects(incomplete.analyze(meeting), /incomplete/)
  const offline = createOllama({ fetcher: async () => { throw new Error('offline') } })
  assert.equal((await offline.status()).ready, false)
  await assert.rejects(offline.analyze(meeting), /Cannot reach Ollama/)
  assert.throws(() => createOllama({ model: 'example:cloud' }), /local/)
})
test('Ollama middleware rejects cross-origin and oversized requests before inference', async () => {
  let middleware
  let calls = 0
  const plugin = ollamaPlugin({ fetcher: async () => { calls++; throw new Error('should not be called') } })
  plugin.configureServer({ middlewares: { use: fn => { middleware = fn } } })
  const server = createServer((req, res) => middleware(req, res, () => { res.writeHead(404); res.end() }))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + server.address().port
  try {
    let r = await fetch(url + '/api/analysis', { method: 'POST', headers: { Origin: 'http://untrusted.example', 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(r.status, 403)
    r = await fetch(url + '/api/analysis', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(128001) })
    assert.equal(r.status, 413)
    r = await fetch(url + '/api/analysis', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' })
    assert.equal(r.status, 400)
    assert.equal(calls, 0)
  } finally { await new Promise(resolve => server.close(resolve)) }
})

test('unsupported and first-person owner guesses become unassigned', () => {
  for (const owner of ['Invented Person', 'I', 'we']) {
    const raw = result()
    raw.tasks[0].owner = owner
    const normalized = normalizeAnalysis(raw, meeting, 'test')
    assert.equal(normalized.tasks[0].owner, null)
    if (owner === 'Invented Person') assert.match(normalized.summary, /owner not specified/)
  }
})

test('an unsupported model deadline leaves a reviewable task instead of rejecting the meeting', () => {
  const raw = result()
  raw.tasks[0].deadlinePhrase = '2099-01-01'
  raw.tasks[0].description = 'Collect details by 2099-01-01'
  raw.summary = 'Rahul must collect details by 2099-01-01.'
  const row = normalizeAnalysis(raw, meeting, 'test')
  assert.equal(row.tasks.length, 2)
  assert.equal(row.tasks[0].owner, 'Rahul')
  assert.equal(row.tasks[0].deadline, null)
  assert.match(row.tasks[0].deadlineNote, /could not be verified/)
  assert.equal(row.tasks[1].deadline, '2026-12-21')
  assert.doesNotMatch(row.tasks[0].description, /2099/)
  assert.doesNotMatch(row.summary, /2099/)
  assert.match(row.summary, /deadlines need review/)
})
test('a rephrased calendar date cannot silently replace the spoken deadline', () => {
  const raw = result()
  raw.tasks[1].deadlinePhrase = '2026-12-21'
  const row = normalizeAnalysis(raw, meeting, 'test')
  assert.equal(row.tasks[1].deadline, null)
  assert.match(row.tasks[1].deadlineNote, /verify|verified/)
  assert.equal(row.tasks[1].evidenceQuote, meeting.segments[2].text)
})
