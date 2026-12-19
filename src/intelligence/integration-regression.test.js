import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeMeeting } from './index.js'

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

test('answers require relevant, certain evidence and respect consecutive questions', () => {
  for (const [q, a, open] of [
    ['Who will approve the budget?', 'Ravi left early.', true],
    ['When is the launch?', 'Maybe Friday.', true],
    ['When is the launch?', 'Not Friday.', true],
    ['Where will we meet?', 'In the conference room.', false],
    ['Who will send the report?', 'Ravi will send the report to Asha.', false],
    ['When is the launch?', 'The review is Friday.', true],
  ]) assert.equal(analyze([q, a]).questions.length, Number(open), q + ' / ' + a)
  assert.deepEqual(analyze(['Is the release approved?', 'Is the demo ready?', 'Yes, the demo is ready.']).questions.map(q => q.segmentId), [1])
  assert.equal(analyze(['Is the release approved?', 'No.']).questions.length, 0)
})

// Expected before execution. Meeting date is Saturday 19 December.
test('realistic meeting matches the written expectations', () => {
  const expected = {
    owners: ['Ravi', 'Asha', null, null, 'Priya', null],
    deadlines: ['2026-12-25', '2026-12-20', null, null, null, null],
    decisionIds: [1, 2],
    questionIds: [8],
    taskIds: [1, 3, 4, 5, 6, 7],
    score: 42,
  }
  const r = analyze([
    'We agreed that Ravi will submit the report by Friday.',
    'We decided to use React.',
    'Asha, you must send the slides tomorrow.',
    'Ravi and Asha will prepare the proposal.',
    { text: "I'll book the room.", speaker: 'Unknown' },
    { text: "I'll check the budget maybe by Friday.", speaker: 'Priya' },
    'Someone needs to update the website.',
    'Who will approve the budget?',
    'The venue is small.',
    'Where will we meet?',
    'In the conference room.',
    "We won't hire another designer.",
  ])
  assert.deepEqual(r.tasks.map(t => t.owner), expected.owners)
  assert.deepEqual(r.tasks.map(t => t.deadline), expected.deadlines)
  assert.deepEqual(r.decisions.map(d => d.segmentId), expected.decisionIds)
  assert.deepEqual(r.questions.map(q => q.segmentId), expected.questionIds)
  assert.deepEqual(r.tasks.map(t => t.segmentId), expected.taskIds)
  assert.equal(r.accountabilityScore, expected.score)
})
