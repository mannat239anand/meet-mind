import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeMeeting, buildReportInsights } from './index.js'
import { isInstruction } from './english-work.js'
import { corpus } from './report-corpus.js'
import { corpusMeeting, evaluateCorpus } from './corpus-evaluate.js'

function meeting(lines, participants = ['Riya']) {
  return {
    date: '2026-12-20', participants,
    segments: lines.map((text, i) => ({ id: i + 1, start: i * 4, end: i * 4 + 3, text })),
  }
}

test('work instructions accept lead words and require an object', () => {
  for (const text of ['Okay, analyze the figures.', 'So prepare the slides.',
    'And upload the files.', 'Then review the plan.', 'Also send the notes.',
    'Please share the draft.', 'Now schedule the meeting.', 'Review and approve the document.']) {
    assert.equal(isInstruction(text), true, text)
  }
  for (const text of ['Share', 'Share the', 'Update on the project.', 'Plan is ready.',
    'Share the report?', 'Please do not send it.', 'Maybe share the report.',
    'Share the report if approved.', 'If approved, share the report.']) {
    assert.equal(isInstruction(text), false, text)
  }
})

test('group action lists split without splitting noun lists or assigning recipients', () => {
  const r = analyzeMeeting(meeting([
    'We need to analyze sales, identify risks and prepare the plan.',
    'Share the notes and budget with Riya.',
    'Review and approve the document.',
  ]))
  assert.deepEqual(r.tasks.map(t => t.description), [
    'We need to analyze sales', 'identify risks', 'prepare the plan.',
    'Share the notes and budget with Riya.', 'Review and approve the document.',
  ])
  assert.ok(r.tasks.every(t => t.owner === null))
  assert.deepEqual(r.tasks.map(t => t.segmentId), [1, 1, 1, 2, 3])
  assert.deepEqual(r.tasks.map(t => t.timestamp), [0, 0, 0, 4, 8])
})

test('mixed instructions and promises keep separate owners and deadlines', () => {
  const r = analyzeMeeting(meeting(['Share the draft and Riya will send the notes by Friday.']))
  assert.deepEqual(r.tasks.map(t => t.owner), [null, 'Riya'])
  assert.deepEqual(r.tasks.map(t => t.deadline), [null, '2026-12-25'])
})

test('conditional and uncertain requests are surfaced without creating tasks', () => {
  const m = meeting(['Riya will send the draft if approved.', 'Riya, could you maybe review the plan?'])
  const a = analyzeMeeting(m)
  assert.equal(a.tasks.length, 0)
  const insights = buildReportInsights(m, a)
  assert.deepEqual(insights.reviewItems.map(r => [r.segmentId, r.reasons]), [
    [1, ['conditional_promise_dropped']], [2, ['request_not_accepted']],
  ])
})

test('insights preserve evidence, missing input and hedged deadline reasons', () => {
  const m = meeting(['Please share the notes maybe by Friday.', 'We also agreed to launch.', 'The budget covers two regions.'], [])
  const a = analyzeMeeting(m)
  const info = buildReportInsights(m, a)
  assert.deepEqual(info.counts, { decisions: 1, tasks: 1, tasksWithOwner: 0, tasksWithDeadline: 0, openQuestions: 0 })
  assert.equal(info.participantsListed, false)
  assert.deepEqual(info.reviewItems[0].reasons, ['no_owner', 'no_deadline', 'deadline_hedged', 'from_instruction'])
  assert.equal(info.reviewItems[0].timestamp, 0)
  assert.equal(info.reviewItems[0].text, m.segments[0].text)
  assert.equal(a.accountabilityScore, 0)
  assert.ok(a.summary.includes('The budget covers two regions.'))
})

test('summaries and topics use discussion evidence in spoken order', () => {
  const m = meeting(['The market covers three regions.', 'Market research shows rising demand.',
    'We decided to launch.', 'Share the draft.'], [])
  const a = analyzeMeeting(m)
  const info = buildReportInsights(m, a)
  assert.ok(a.summary.indexOf(m.segments[0].text) < a.summary.indexOf(m.segments[1].text))
  assert.ok(info.topics.includes('market'))
  assert.deepEqual(info.keyPoints.map(p => p.segmentId), [1, 2])
})

test('hand-labelled invented corpus matches extraction and review reasons', () => {
  for (const example of corpus) {
    const m = corpusMeeting(example)
    const a = analyzeMeeting(m)
    const info = buildReportInsights(m, a)
    assert.deepEqual(a.tasks.map(t => [t.segmentId, t.description, t.owner, t.deadline]), example.expected.tasks, example.name)
    assert.deepEqual(a.decisions.map(d => [d.segmentId, d.text]), example.expected.decisions, example.name)
    assert.deepEqual(a.questions.map(q => [q.segmentId, q.text]), example.expected.questions, example.name)
    for (const [id, reason] of example.expected.reasons)
      assert.ok(info.reviewItems.some(r => r.segmentId === id && r.reasons.includes(reason)), example.name + ': ' + reason)
  }
  const { totals, fields } = evaluateCorpus()
  for (const row of Object.values(totals)) {
    assert.equal(row.falsePositive, 0)
    assert.equal(row.falseNegative, 0)
  }
  assert.equal(fields.correctOwners, fields.matchedTasks)
  assert.equal(fields.correctDeadlines, fields.matchedTasks)
})
