import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeMeeting } from './index.js'

const meeting = {
  date: '2026-12-19', // a Saturday
  participants: ['Ravi', 'Priya'],
  segments: [
    { id: 1, start: 0, end: 5, text: 'We decided to launch on Monday.' },
    { id: 2, start: 5.5, end: 11, text: 'Ravi will send the notes by Friday.' },
    { id: 3, start: 12, end: 19, text: 'Who will book the venue?' },
    { id: 4, start: 20, end: 25, text: 'Someone needs to update the budget.' },
    { id: 5, start: 26, end: 29, text: 'Maybe we should hire another designer.' },
    { id: 6, start: 30, end: 39, text: 'Priya will not attend the workshop.' },
    { id: 7, start: 40, end: 45, text: 'Ravi will send the notes by Friday.' },
  ],
}

test('analyses a practice meeting with traceable evidence', () => {
  const r = analyzeMeeting(meeting)

  assert.deepEqual(r.decisions, [
    { text: 'We decided to launch on Monday.', segmentId: 1, timestamp: 0 },
  ])
  assert.deepEqual(r.questions, [
    { text: 'Who will book the venue?', segmentId: 3, timestamp: 12 },
  ])

  assert.equal(r.tasks.length, 2)
  assert.deepEqual(r.tasks[0], {
    id: 'task-1',
    description: 'Ravi will send the notes by Friday.',
    owner: 'Ravi',
    deadline: '2026-12-25',
    status: 'pending',
    segmentId: 2,
    timestamp: 5.5,
  })
  assert.equal(r.tasks[1].owner, null)
  assert.equal(r.tasks[1].deadline, null)
  assert.equal(r.tasks[1].segmentId, 4)
  assert.notEqual(r.tasks[0].id, r.tasks[1].id)

  assert.equal(r.accountabilityScore, 50)
  assert.equal(
    r.summary,
    'We decided to launch on Monday. Ravi will send the notes by Friday. Someone needs to update the budget.'
  )
})

test('empty or missing meeting gives empty results', () => {
  for (const input of [{ segments: [] }, undefined]) {
    const r = analyzeMeeting(input)
    assert.equal(r.summary, '')
    assert.deepEqual(r.tasks, [])
    assert.deepEqual(r.decisions, [])
    assert.deepEqual(r.questions, [])
    assert.equal(r.accountabilityScore, null)
  }
})

test('a repeated sentence does not create two tasks', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi'],
    segments: [
      { id: 1, start: 0, end: 3, text: 'Ravi will send it.' },
      { id: 2, start: 4, end: 7, text: 'ravi will send it' },
    ],
  })
  assert.equal(r.tasks.length, 1)
  assert.equal(r.tasks[0].segmentId, 1)
})

test('summary keeps at most three sentences in spoken order', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: [],
    segments: [
      { id: 1, start: 0, end: 2, text: 'We decided on plan one.' },
      { id: 2, start: 2, end: 4, text: 'We decided on plan two.' },
      { id: 3, start: 4, end: 6, text: 'We decided on plan three.' },
      { id: 4, start: 6, end: 8, text: 'We decided on plan four.' },
    ],
  })
  assert.equal(r.decisions.length, 4)
  assert.equal(r.summary, 'We decided on plan one. We decided on plan two. We decided on plan three.')
})
test('owner and deadline come from the committing clause', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi', 'Asha'],
    segments: [
      { id: 1, start: 0, end: 4, text: "Ravi won't present, but Asha will send the notes by Friday." },
    ],
  })
  assert.equal(r.tasks.length, 1)
  assert.equal(r.tasks[0].owner, 'Asha')
  assert.equal(r.tasks[0].deadline, '2026-12-25')
  assert.equal(r.tasks[0].segmentId, 1)
  assert.equal(r.tasks[0].timestamp, 0)
})

test('two commitments in one sentence become two tasks', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi', 'Priya'],
    segments: [{ id: 3, start: 8, end: 12, text: 'Ravi will send the notes, and Priya will book the venue.' }],
  })
  assert.equal(r.tasks.length, 2)
  assert.deepEqual(r.tasks.map((t) => t.owner), ['Ravi', 'Priya'])
  assert.deepEqual(r.tasks.map((t) => t.id), ['task-1', 'task-2'])
  assert.ok(r.tasks.every((t) => t.segmentId === 3 && t.timestamp === 8))
})
test('predictions and scheduled events do not become tasks', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi'],
    segments: [
      { id: 1, start: 0, end: 3, text: 'The server will be offline tomorrow.' },
      { id: 2, start: 3, end: 6, text: 'The meeting will start at 10 AM.' },
      { id: 3, start: 6, end: 9, text: 'Ravi will send the notes by Friday.' },
    ],
  })
  assert.equal(r.tasks.length, 1)
  assert.equal(r.tasks[0].owner, 'Ravi')
  assert.equal(r.tasks[0].segmentId, 3)
})
test('the second half of a split negated sentence is not a false commitment', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi'],
    segments: [
      { id: 1, start: 0, end: 1.5, text: "Ravi won't" },
      { id: 2, start: 1.6, end: 4, text: 'need to resend the file.' },
    ],
  })
  assert.equal(r.tasks.length, 0)
})