import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createGroq, createHostedMiddleware, HOSTED_MODEL } from './groq.js'

const input = {
  cloudConsent: true, title: 'Fictional meeting', date: '2026-12-19', participants: ['Asha'],
  segments: [{ id: 1, start: 0, text: 'Asha will prepare the slides by Monday.' }],
}
const output = () => ({
  summary: 'Asha will prepare the slides by Monday.',
  tasks: [{ description: 'Prepare the slides', owner: 'Asha', deadlinePhrase: 'by Monday', segmentIds: ['1'], evidenceQuote: input.segments[0].text }],
  decisions: [], questions: [],
})
const success = () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(output()) } }] })
const configured = { apiKey: 'test-server-key-not-a-real-key', freePlanConfirmed: true }

test('hosted calls fail closed without consent, a server key or free-plan confirmation', async () => {
  let calls = 0
  const fetcher = async () => { calls++; return success() }
  await assert.rejects(createGroq({ fetcher }).analyze(input), /not configured/)
  await assert.rejects(createGroq({ apiKey: configured.apiKey, fetcher }).analyze(input), /Free plan/)
  await assert.rejects(createGroq({ ...configured, fetcher }).analyze({ ...input, cloudConsent: false }), /Confirm/)
  assert.equal(calls, 0)
})
test('hosted request uses only the fixed model, a server-side key and normalized text', async () => {
  let sent
  const provider = createGroq({ ...configured, fetcher: async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Bearer ' + configured.apiKey)
    sent = JSON.parse(options.body)
    return success()
  } })
  const result = await provider.analyze({ ...input, audio: 'private-audio-marker', model: 'paid-model', segments: input.segments.map(s => ({ ...s, audio: 'private-segment-marker' })) })
  assert.equal(sent.model, HOSTED_MODEL)
  assert.equal(sent.response_format.json_schema.strict, true)
  assert.equal(sent.response_format.json_schema.schema.properties.tasks.items.properties.segmentIds.items.type, 'string')
  assert.ok(!JSON.stringify(sent).includes('private-audio-marker'))
  assert.ok(!JSON.stringify(sent).includes('private-segment-marker'))
  assert.ok(!JSON.stringify(result).includes(configured.apiKey))
  assert.ok(!JSON.stringify(provider.status()).includes(configured.apiKey))
  assert.equal(result.tasks[0].segmentId, 1)
  assert.equal(result.tasks[0].deadline, '2026-12-21')
  assert.equal(result.analysisMode, 'hosted')
  assert.equal(result.analysisProvider, 'groq')
})
test('free quota responses impose cooldown without a paid fallback or automatic retry', async () => {
  let time = Date.UTC(2026, 11, 19)
  let calls = 0
  const provider = createGroq({
    ...configured, now: () => time,
    fetcher: async () => { calls++; return new Response('', { status: 429, headers: { 'retry-after': '30' } }) },
  })
  await assert.rejects(provider.analyze(input), error => error.status === 429 && error.retryAfter === 30)
  await assert.rejects(provider.analyze(input), /temporarily exhausted/)
  assert.equal(calls, 1)
  assert.equal(provider.status().ready, false)
  time += 31000
  await assert.rejects(provider.analyze(input), error => error.status === 429)
  assert.equal(calls, 2)
})
test('a billing-required response blocks further hosted requests until server restart', async () => {
  let calls = 0
  const provider = createGroq({ ...configured, fetcher: async () => { calls++; return new Response('', { status: 402 }) } })
  await assert.rejects(provider.analyze(input), /billing/)
  await assert.rejects(provider.analyze(input), /billing/)
  assert.equal(calls, 1)
  assert.equal(provider.status().ready, false)
})
test('app request caps count all upstream attempts and reset without switching providers', async () => {
  let time = Date.UTC(2026, 11, 19)
  let calls = 0
  const provider = createGroq({ ...configured, now: () => time, perMinute: 1, perDay: 2, fetcher: async () => { calls++; return success() } })
  await provider.analyze(input)
  await assert.rejects(provider.analyze(input), error => error.status === 429)
  time += 60001
  await provider.analyze(input)
  time += 60001
  await assert.rejects(provider.analyze(input), /daily/)
  assert.equal(calls, 2)
})
test('malformed hosted output receives one bounded retry and then retains existing validation rules', async () => {
  let calls = 0
  const provider = createGroq({ ...configured, fetcher: async () => {
    calls++
    if (calls === 1) return Response.json({ choices: [{ finish_reason: 'length', message: { content: '{bad' } }] })
    return success()
  } })
  const result = await provider.analyze(input)
  assert.equal(calls, 2)
  assert.equal(result.tasks[0].owner, 'Asha')
  calls = 0
  const broken = createGroq({ ...configured, fetcher: async () => { calls++; return Response.json({}) } })
  await assert.rejects(broken.analyze(input), /retained/)
  assert.equal(calls, 2)
})
test('auth and network errors do not expose credentials or provider response bodies', async () => {
  for (const status of [401, 403, 500]) {
    let calls = 0
    const provider = createGroq({ ...configured, fetcher: async () => { calls++; return new Response(configured.apiKey, { status }) } })
    await assert.rejects(provider.analyze(input), e => e.status === 503 && !e.message.includes(configured.apiKey))
    assert.equal(calls, 1)
  }
  await assert.rejects(createGroq({ ...configured, fetcher: async () => { throw new Error(configured.apiKey) } }).analyze(input), e => e.status === 503 && !e.message.includes(configured.apiKey))
})
test('HTTP endpoint requires consent and returns retry hints while keeping the key private', async () => {
  const middleware = createHostedMiddleware({ ...configured, fetcher: async () => new Response('', { status: 429, headers: { 'retry-after': '12' } }) })
  const server = createServer((req,res) => middleware(req,res,() => {res.writeHead(404);res.end()}))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + server.address().port
  try {
    const status = await (await fetch(url + '/api/hosted/status')).text()
    assert.ok(!status.includes(configured.apiKey))
    let response = await fetch(url + '/api/hosted-analysis', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, cloudConsent: false }) })
    assert.equal(response.status, 403)
    response = await fetch(url + '/api/hosted-analysis', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
    assert.equal(response.status, 429)
    assert.equal(response.headers.get('retry-after'), '12')
    assert.ok(!(await response.text()).includes(configured.apiKey))
  } finally { await new Promise(resolve => server.close(resolve)) }
})
