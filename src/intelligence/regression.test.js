import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeMeeting, calculateScore } from './index.js'

function analyze(lines, participants = ['Ravi', 'Asha', 'Priya']) {
  return analyzeMeeting({
    date: '2026-12-19',
    participants,
    segments: lines.map((line, i) => ({
      id: i + 1, start: i * 4, end: i * 4 + 3,
      ...(typeof line === 'string' ? { text: line } : line),
    })),
  })
}

test('addressed obligations produce one task and full credit', () => {
  for (const text of ['Ravi, you must send the report by Friday.', 'Ravi, you need to send the report by Friday.']) {
    const r = analyze([text])
    assert.equal(r.tasks.length, 1)
    assert.deepEqual([r.tasks[0].owner, r.tasks[0].deadline, r.tasks[0].segmentId, r.tasks[0].timestamp],
      ['Ravi', '2026-12-25', 1, 0])
    assert.equal(r.accountabilityScore, 100)
  }
})

test('shared subjects stay intact and independent subjects split', () => {
  for (const text of ['Ravi and Asha will send the report.', 'Ravi and I will prepare the proposal.']) {
    const r = analyze([{ text, speaker: 'Priya' }])
    assert.deepEqual(r.tasks.map(t => [t.description, t.owner]), [[text, null]])
  }
  assert.deepEqual(analyze(['Ravi will send the report and Asha will prepare the presentation.']).tasks.map(t => t.owner), ['Ravi', 'Asha'])
  assert.deepEqual(analyze(['Ravi will send the report to Asha.', 'Asha will review and approve the document.']).tasks.map(t => t.owner), ['Ravi', 'Asha'])
})

test('embedded and introductory subjects retain their owners and evidence', () => {
  for (const [text, owner] of [
    ['We agreed that Ravi will submit the report by Friday.', 'Ravi'],
    ['We decided that Asha will prepare the slides.', 'Asha'],
    ['The team agreed that Ravi will contact the client.', 'Ravi'],
    ['Everyone confirmed that Priya will organize the event.', 'Priya'],
    ['After the meeting, Ravi will send the notes.', 'Ravi'],
    ['On Friday, Asha will submit the proposal.', 'Asha'],
    ['When the review ends, I will email the minutes.', 'Priya'],
    ['Ravi will send the report to Asha.', 'Ravi'],
  ]) {
    const r = analyze([{ text, speaker: 'Priya' }])
    assert.equal(r.tasks.length, 1, text)
    assert.equal(r.tasks[0].owner, owner, text)
    assert.equal(r.tasks[0].segmentId, 1)
    assert.equal(r.tasks[0].timestamp, 0)
    if (/^(We|The team|Everyone)/.test(text)) assert.equal(r.decisions.length, 1)
  }
})

test('straight and curly contractions split and respect speaker identity', () => {
  for (const [straight, curly] of [["I'll", 'I’ll'], ["We'll", 'We’ll'], ["He'll", 'He’ll'], ["She'll", 'She’ll']]) {
    for (const contraction of [straight, curly]) {
      const r = analyze([{ text: 'Ravi will send the report and ' + contraction + ' prepare the slides.', speaker: 'Asha' }])
      assert.equal(r.tasks.length, 2, contraction)
      assert.equal(r.tasks[1].owner, /^I/.test(contraction) ? 'Asha' : null)
      assert.ok(r.tasks[1].description.startsWith(contraction))
    }
  }
  assert.equal(analyze([{ text: "I'll send the notes.", speaker: 'Speaker 1' }], ['Speaker 1']).tasks[0].owner, null)
  assert.deepEqual(analyze([{ text: "I'll send the notes.", speaker: 'Ravi' }, { text: "I'll send the notes.", speaker: 'Asha' }]).tasks.map(t => t.owner), ['Ravi', 'Asha'])
})

test('hypotheses stay out while conditional agreements retain their conditions', () => {
  for (const text of ['If we agreed to launch, we would need more time.', 'What if we decided to change the design?', 'We might approve the proposal tomorrow.', 'Maybe we should switch vendors.', 'We have not decided whether to launch.']) {
    assert.equal(analyze([text]).decisions.length, 0, text)
  }
  const r = analyze(['We agreed to launch if funding arrives.'])
  assert.equal(r.decisions[0].text, 'We agreed to launch if funding arrives.')
})

test('explicit deadlines beat contextual dates and uncertain dates remain empty', () => {
  const r = analyze(['Ravi will review Monday notes and send the report by Friday.', 'Asha will send the slides maybe by Friday.'])
  assert.deepEqual(r.tasks.map(t => t.deadline), ['2026-12-25', null])
  assert.equal(calculateScore(r.tasks), 75)
  assert.equal(calculateScore([]), null)
  assert.equal(calculateScore([{ owner: null, deadline: null, review: 'rejected' }].filter(t => t.review !== 'rejected')), null)
})

test('long discussion only transcripts summarize unique statements in order', () => {
  const lines = Array.from({ length: 12000 }, (_, i) => 'Discussion topic ' + (i % 100) + '.')
  assert.equal(analyze(lines).summary, 'Discussion topic 0. Discussion topic 1. Discussion topic 2.')
})

