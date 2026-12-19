import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeMeeting } from './index.js'
import { findDeadline } from './dates.js'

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

test('Hinglish commitments, requests and decisions keep original evidence', () => {
  const r = analyze([
    'Humne decide kiya ki launch Monday ko hoga.',
    'Ravi Friday tak report bhejega.',
    'Asha, slides taiyar kar do.',
    { text: 'Main kal notes bhejunga.', speaker: 'Priya' },
    'Ravi aur Asha report bhejenge.',
  ])
  assert.equal(r.decisions.length, 1)
  assert.deepEqual(r.tasks.map(t => t.owner), ['Ravi', 'Asha', 'Priya', null])
  assert.deepEqual(r.tasks.map(t => t.deadline), ['2026-12-25', null, '2026-12-20', null])
  assert.equal(r.tasks[0].description, 'Ravi Friday tak report bhejega.')
  assert.deepEqual(r.tasks.map(t => t.segmentId), [2, 3, 4, 5])
})

test('Devanagari Hindi supports decisions, tasks and known speakers', () => {
  const r = analyze([
    'हमने तय किया कि लॉन्च सोमवार को होगा।',
    'रवि शुक्रवार तक रिपोर्ट भेजेगा।',
    { text: 'मैं कल नोट्स भेजूँगी।', speaker: 'आशा' },
    { text: 'मैं रिपोर्ट भेजूँगा।', speaker: 'Speaker 1' },
  ], ['रवि', 'आशा', 'Speaker 1'])
  assert.equal(r.decisions.length, 1)
  assert.deepEqual(r.tasks.map(t => t.owner), ['रवि', 'आशा', null])
  assert.deepEqual(r.tasks.map(t => t.deadline), ['2026-12-25', '2026-12-20', null])
})

test('Hindi questions, uncertainty and negation remain conservative', () => {
  const r = analyze([
    'लॉन्च कब होगा?',
    'शायद शुक्रवार को।',
    'रिपोर्ट कौन भेजेगा?',
    'रवि रिपोर्ट भेजेगा।',
    'अगर हम तय करें तो समय लगेगा।',
    'Asha report nahi bhejegi.',
    'क्या बजट मंजूर है?',
    'हाँ।',
  ], ['रवि', 'आशा'])
  assert.deepEqual(r.questions.map(q => q.segmentId), [1])
  assert.equal(r.decisions.length, 0)
  assert.deepEqual(r.tasks.map(t => t.owner), ['रवि'])
})

test('Hindi and Hinglish dates use the meeting date and explicit deadlines', () => {
  assert.equal(findDeadline('शुक्रवार तक', '2026-12-19'), '2026-12-25')
  assert.equal(findDeadline('kal tak', '2026-12-23'), '2026-12-24')
  assert.equal(findDeadline('Monday ko review aur Friday tak submit', '2026-12-19'), '2026-12-25')
})

test('mixed scripts resolve unique participant names and speakers', () => {
  const r = analyze([
    'हमने तय किया कि रवि रिपोर्ट भेजेगा।',
    'आशा शुक्रवार तक स्लाइड्स बनाएगी।',
    { text: 'मैं कल नोट्स भेजूँगा।', speaker: 'प्रिया' },
    'रवि, रिपोर्ट भेज दो।',
  ])
  assert.equal(r.decisions.length, 1)
  assert.deepEqual(r.tasks.map(t => t.owner), ['Ravi', 'Asha', 'Priya', 'Ravi'])
  assert.equal(r.tasks[1].deadline, '2026-12-25')
})

test('Hinglish conjunctions distinguish shared and independent subjects', () => {
  const r = analyze([
    'Ravi report bhejega aur Asha slides banayegi.',
    'Ravi aur Asha report bhejenge.',
    'Ravi report Asha ko bhejega.',
  ])
  assert.deepEqual(r.tasks.map(t => t.owner), ['Ravi', 'Asha', null, 'Ravi'])
})

test('Hindi and Hinglish answers require certainty', () => {
  const r = analyze([
    'रिपोर्ट कब भेजेंगे?',
    'शायद शुक्रवार तक।',
    'Budget kaun bhejega?',
    'Ravi budget bhejega.',
    'Kya demo ready hai?',
    'Haan.',
  ])
  assert.deepEqual(r.questions.map(q => q.segmentId), [1])
})

test('uncertain Hindi deadlines leave the commitment available for review', () => {
  const r = analyze(['Ravi shayad Friday tak report bhejega.', 'आशा शायद शुक्रवार तक रिपोर्ट भेजेगी।'])
  assert.deepEqual(r.tasks.map(t => t.owner), ['Ravi', 'Asha'])
  assert.deepEqual(r.tasks.map(t => t.deadline), [null, null])
})

test('English requests can address a Devanagari participant', () => {
  const r = analyze(['रवि, can you send the report by Friday?'], ['रवि'])
  assert.equal(r.tasks.length, 1)
  assert.equal(r.tasks[0].owner, 'रवि')
})
