import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeMeeting, calculateScore } from './index.js'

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
test('malformed input never throws and always returns the full shape', () => {
  const inputs = [
    null,
    undefined,
    {},
    { segments: 'oops' },
    { segments: [null, undefined, { id: 1 }, { id: 2, start: 0, text: 42 }] },
    { segments: [{ id: 1, start: 0, end: 1, text: 'Ravi will send it.' }], participants: 'Ravi', date: 'nope' },
  ]
  for (const input of inputs) {
    const r = analyzeMeeting(input)
    assert.equal(typeof r.summary, 'string')
    assert.ok(Array.isArray(r.tasks))
    assert.ok(Array.isArray(r.decisions))
    assert.ok(Array.isArray(r.questions))
    assert.ok(r.accountabilityScore === null || Number.isInteger(r.accountabilityScore))
  }
})

test('a realistic meeting with no punctuation and a split sentence', () => {
  const r = analyzeMeeting({
    date: '2026-12-19', // a Saturday
    participants: ['Ravi', 'Priya', 'Asha'],
    segments: [
      { id: 1, start: 0, end: 4, text: 'okay so lets start with the launch' },
      { id: 2, start: 4, end: 8, text: 'we decided to launch on Monday' },
      { id: 3, start: 10, end: 14, text: 'Ravi will send the notes by Friday' },
      { id: 4, start: 15, end: 18, text: 'who is booking the venue' },
      { id: 5, start: 20, end: 21, text: 'Priya will' },
      { id: 6, start: 21.5, end: 25, text: 'check the budget tomorrow' },
      { id: 7, start: 30, end: 34, text: 'someone needs to update the slides' },
      { id: 8, start: 35, end: 38, text: 'maybe we should hire another designer' },
      { id: 9, start: 39, end: 42, text: 'Asha will not attend the workshop' },
    ],
  })

  assert.deepEqual(r.decisions, [
    { text: 'we decided to launch on Monday', segmentId: 2, timestamp: 4 },
  ])
  assert.deepEqual(r.questions, [
    { text: 'who is booking the venue', segmentId: 4, timestamp: 15 },
  ])
  assert.deepEqual(r.tasks.map((t) => t.owner), ['Ravi', 'Priya', null])
  assert.deepEqual(r.tasks.map((t) => t.deadline), ['2026-12-25', '2026-12-20', null])
  assert.deepEqual(r.tasks.map((t) => t.segmentId), [3, 5, 7])
  assert.deepEqual(r.tasks.map((t) => t.timestamp), [10, 20, 30])
  assert.equal(r.accountabilityScore, 67)
  assert.ok(r.summary.startsWith('we decided to launch on Monday'))
})
test('a first-person promise gets the speaker as owner, and tasks stay contract-shaped', () => {
  const r = analyzeMeeting({
    date: '2026-12-19', // a Saturday
    participants: ['Ravi', 'Priya'],
    segments: [
      { id: 1, start: 0, end: 3, text: "I'll send the notes by Friday.", speaker: 'Priya' },
      { id: 2, start: 4, end: 7, text: 'I will book the venue.', speaker: 'Speaker 2' },
      { id: 3, start: 8, end: 11, text: 'I will update the slides.' },
    ],
  })
  assert.deepEqual(r.tasks.map((t) => t.owner), ['Priya', null, null])
  assert.deepEqual(r.tasks.map((t) => t.deadline), ['2026-12-25', null, null])
  assert.equal('speaker' in r.tasks[0], false)
  assert.equal(r.accountabilityScore, 33)
})

test('a promise split across two segments keeps the speaker', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi', 'Priya'],
    segments: [
      { id: 1, start: 0, end: 1, text: 'I will', speaker: 'Ravi' },
      { id: 2, start: 1.2, end: 3, text: 'send the report tomorrow.', speaker: 'Ravi' },
    ],
  })
  assert.equal(r.tasks.length, 1)
  assert.equal(r.tasks[0].owner, 'Ravi')
  assert.equal(r.tasks[0].deadline, '2026-12-20')
  assert.equal(r.tasks[0].segmentId, 1)
})

test('speaker ownership applies only to the first-person clause', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi', 'Priya'],
    segments: [
      { id: 1, start: 0, end: 4, text: "Ravi won't present, but I will send the notes.", speaker: 'Priya' },
    ],
  })
  assert.equal(r.tasks.length, 1)
  assert.equal(r.tasks[0].owner, 'Priya')
})
test('a request to a named participant becomes a task; other questions stay questions', () => {
  const r = analyzeMeeting({
    date: '2026-12-19', // a Saturday
    participants: ['Riya', 'Ravi'],
    segments: [
      { id: 1, start: 0, end: 3, text: 'Riya, can you send the report by Friday?' },
      { id: 2, start: 4, end: 7, text: 'Can you update the slides?' },
      { id: 3, start: 8, end: 11, text: 'Can Ravi finish the presentation?' },
      { id: 4, start: 12, end: 15, text: 'Riya, can you hear me?' },
    ],
  })
  assert.equal(r.tasks.length, 1)
  assert.equal(r.tasks[0].owner, 'Riya')
  assert.equal(r.tasks[0].deadline, '2026-12-25')
  assert.equal(r.tasks[0].segmentId, 1)
  assert.equal(r.tasks[0].description, 'Riya, can you send the report by Friday?')
  assert.deepEqual(r.questions.map((q) => q.segmentId), [2, 3, 4])
})

test('requests work on unpunctuated lowercase transcripts', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Riya', 'Ravi'],
    segments: [
      { id: 1, start: 0, end: 3, text: 'riya can you send the report tomorrow' },
      { id: 2, start: 4, end: 7, text: 'ravi please book the venue' },
    ],
  })
  assert.deepEqual(r.tasks.map((t) => t.owner), ['Riya', 'Ravi'])
  assert.deepEqual(r.tasks.map((t) => t.deadline), ['2026-12-20', null])
  assert.equal(r.accountabilityScore, 75)
})
test('a rejected proposal creates no task and no decision', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi'],
    segments: [
      { id: 1, start: 0, end: 3, text: "No, we won't hire anyone." },
      { id: 2, start: 4, end: 7, text: 'We should not hire another designer.' },
    ],
  })
  assert.equal(r.tasks.length, 0)
  assert.equal(r.decisions.length, 0)
})

test('an uncertain deadline keeps the commitment and leaves the deadline empty', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi'],
    segments: [{ id: 1, start: 0, end: 3, text: 'Ravi will send the notes maybe by Friday.' }],
  })
  assert.equal(r.tasks.length, 1)
  assert.equal(r.tasks[0].owner, 'Ravi')
  assert.equal(r.tasks[0].deadline, null)
  assert.equal(r.tasks[0].segmentId, 1)
})

test('an uncertain commitment is still not a task', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi'],
    segments: [{ id: 1, start: 0, end: 3, text: 'Maybe Ravi will send the notes by Friday.' }],
  })
  assert.equal(r.tasks.length, 0)
})
test('a hedged deadline is left empty while a firm one is kept', () => {
  const r = analyzeMeeting({
    date: '2026-12-19', // a Saturday
    participants: ['Ravi', 'Priya'],
    segments: [
      { id: 1, start: 0, end: 3, text: 'Ravi will send the notes perhaps tomorrow.' },
      { id: 2, start: 4, end: 7, text: 'Priya will book the venue tomorrow.' },
    ],
  })
  assert.deepEqual(r.tasks.map((t) => t.owner), ['Ravi', 'Priya'])
  assert.deepEqual(r.tasks.map((t) => t.deadline), [null, '2026-12-20'])
  assert.equal(r.accountabilityScore, 75)
})
test('answered questions are left out and unanswered ones stay open', () => {
  const r = analyzeMeeting({
    date: '2026-12-19', // a Saturday
    participants: ['Priya', 'Ravi'],
    segments: [
      { id: 1, start: 0, end: 3, text: 'Who is booking the venue?' },
      { id: 2, start: 3, end: 6, text: 'Priya is booking the venue.' },
      { id: 3, start: 6, end: 9, text: 'Is the budget approved?' },
      { id: 4, start: 9, end: 12, text: 'Yes, it is.' },
      { id: 5, start: 12, end: 15, text: 'When is the launch?' },
      { id: 6, start: 15, end: 18, text: 'On Friday.' },
      { id: 7, start: 18, end: 21, text: 'What is the plan for hiring?' },
      { id: 8, start: 21, end: 24, text: 'We talked about the budget.' },
      { id: 9, start: 24, end: 27, text: 'Where will we meet?' },
    ],
  })
  assert.deepEqual(r.questions.map((q) => q.segmentId), [7, 9])
  assert.deepEqual(r.questions[0], {
    text: 'What is the plan for hiring?',
    segmentId: 7,
    timestamp: 18,
  })
})

test('an answer too far away or too late does not count', () => {
  const far = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Priya'],
    segments: [
      { id: 1, start: 0, end: 3, text: 'Who is booking the venue?' },
      { id: 2, start: 3, end: 6, text: 'The sky is clear today.' },
      { id: 3, start: 6, end: 9, text: 'Lunch is at noon.' },
      { id: 4, start: 9, end: 12, text: 'The doors open early.' },
      { id: 5, start: 12, end: 15, text: 'Priya is booking the venue.' },
    ],
  })
  assert.equal(far.questions.length, 1)

  const late = analyzeMeeting({
    date: '2026-12-19',
    participants: [],
    segments: [
      { id: 1, start: 0, end: 3, text: 'Is the budget approved?' },
      { id: 2, start: 60, end: 62, text: 'Yes.' },
    ],
  })
  assert.equal(late.questions.length, 1)
})

test('an unrelated sentence naming a participant does not answer a who question', () => {
  const r = analyzeMeeting({
    date: '2026-12-19',
    participants: ['Priya'],
    segments: [
      { id: 1, start: 0, end: 3, text: 'who is booking the venue' },
      { id: 2, start: 3, end: 8, text: 'Priya will check the budget tomorrow' },
    ],
  })
  assert.equal(r.questions.length, 1)
  assert.equal(r.questions[0].segmentId, 1)
})
const practice = {
  date: '2026-12-19', // a Saturday
  participants: ['Riya', 'Ravi', 'Meera'],
  segments: [
    { id: 1, start: 0, end: 3, text: "Okay, let's start with the launch plan." },
    { id: 2, start: 3, end: 6, text: 'We decided to launch on Monday.' },
    { id: 3, start: 6, end: 10, text: 'Riya, can you send the invite by Friday?' },
    { id: 4, start: 10, end: 12, text: "I'll book the venue." },
    { id: 5, start: 12, end: 16, text: 'Ravi will update the slides tomorrow.' },
    { id: 6, start: 16, end: 19, text: "We won't hire another designer." },
    { id: 7, start: 19, end: 23, text: 'Meera will send the report maybe by Friday.' },
    { id: 8, start: 23, end: 26, text: 'Who is handling the budget?' },
    { id: 9, start: 27, end: 31, text: 'Someone needs to update the website.' },
    { id: 10, start: 31, end: 34, text: 'Maybe we should switch vendors.' },
  ],
}

test('practice meeting matches the results written down in advance', () => {
  const r = analyzeMeeting(practice)
  assert.deepEqual(r.decisions, [
    { text: 'We decided to launch on Monday.', segmentId: 2, timestamp: 3 },
  ])
  assert.deepEqual(r.tasks.map((t) => t.segmentId), [3, 4, 5, 7, 9])
  assert.deepEqual(r.tasks.map((t) => t.owner), ['Riya', null, 'Ravi', 'Meera', null])
  assert.deepEqual(r.tasks.map((t) => t.deadline), ['2026-12-25', null, '2026-12-20', null, null])
  assert.deepEqual(r.questions, [
    { text: 'Who is handling the budget?', segmentId: 8, timestamp: 23 },
  ])
  assert.equal(r.accountabilityScore, 50)
  assert.equal(
    r.summary,
    "We decided to launch on Monday. Riya, can you send the invite by Friday? I'll book the venue."
  )
})

test('the score follows owner edits', () => {
  const { tasks } = analyzeMeeting(practice)
  const filled = tasks.map((t, i) => (i === 4 ? { ...t, owner: 'Asha' } : t))
  assert.equal(calculateScore(filled), 60)
  const cleared = tasks.map((t, i) => (i === 0 ? { ...t, owner: null } : t))
  assert.equal(calculateScore(cleared), 40)
})
function analyzeLines(lines) {
  return analyzeMeeting({
    date: '2026-12-19',
    participants: ['Ravi', 'Priya'],
    segments: lines.map((line, i) => ({
      id: i + 1, start: i * 4, end: i * 4 + 3,
      ...(typeof line === 'string' ? { text: line } : line),
    })),
  })
}

test('a decision and a commitment can share a sentence', () => {
  const r = analyzeLines(['We decided to launch and Ravi will send the invite by Friday.'])
  assert.equal(r.decisions.length, 1)
  assert.equal(r.tasks.length, 1)
  assert.equal(r.tasks[0].owner, 'Ravi')
  assert.equal(r.tasks[0].deadline, '2026-12-25')
})

test('independent commitments need no comma', () => {
  const r = analyzeLines(['Ravi will send the notes by Friday and Priya will book the venue tomorrow.'])
  assert.deepEqual(r.tasks.map(t => t.owner), ['Ravi', 'Priya'])
  assert.deepEqual(r.tasks.map(t => t.deadline), ['2026-12-25', '2026-12-20'])
  assert.ok(r.tasks.every(t => t.segmentId === 1 && t.timestamp === 0))
})

test('explicit due dates take priority over contextual dates', () => {
  const r = analyzeLines(['Ravi will review Monday notes and send the report by Friday.'])
  assert.equal(r.tasks[0].deadline, '2026-12-25')
})

test('first person promises from different speakers remain separate', () => {
  const r = analyzeLines([
    { text: "I'll send the notes.", speaker: 'Ravi' },
    { text: "I'll send the notes.", speaker: 'Priya' },
    { text: "I'll send the notes.", speaker: 'Ravi' },
  ])
  assert.deepEqual(r.tasks.map(t => t.owner), ['Ravi', 'Priya'])
})

test('a recipient does not become the task owner', () => {
  const r = analyzeLines(['Ravi will send the report to Priya.', 'Someone will send the notes to Priya.'])
  assert.deepEqual(r.tasks.map(t => t.owner), ['Ravi', null])
})

test('a recipient or uncertain response does not resolve a who question', () => {
  const r = analyzeLines(['Who will send the report?', 'Someone will send the report to Priya.'])
  assert.equal(r.questions.length, 1)
  assert.equal(analyzeLines(['Who will send the report?', 'Maybe Priya will send the report.']).questions.length, 1)
  assert.equal(analyzeLines(['Who will send the report?', 'Priya will send the report.']).questions.length, 0)
})

test('discussion only meetings have a traceable fallback summary', () => {
  const r = analyzeLines(['The launch plan covers three regions.', 'The budget is tight.', 'The venue is small.'])
  assert.equal(r.summary, 'The launch plan covers three regions. The budget is tight. The venue is small.')
  assert.equal(r.tasks.length, 0)
})
