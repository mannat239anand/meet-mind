import test from 'node:test'
import assert from 'node:assert/strict'
import { splitSentences } from './sentences.js'

test('keeps segment id and a start time of zero', () => {
  const result = splitSentences([{ id: 7, start: 0, end: 4, text: 'We start now.' }])
  assert.deepEqual(result, [{ segmentId: 7, timestamp: 0, text: 'We start now.' }])
})

test('splits several sentences in one segment, same evidence', () => {
  const result = splitSentences([
    { id: 1, start: 12.5, end: 20, text: 'We agreed on the budget. Who owns the venue?' },
  ])
  assert.equal(result.length, 2)
  assert.equal(result[0].text, 'We agreed on the budget.')
  assert.equal(result[1].text, 'Who owns the venue?')
  assert.ok(result.every((s) => s.segmentId === 1 && s.timestamp === 12.5))
})

test('cleans extra spaces and skips empty segments', () => {
  const result = splitSentences([
    { id: 1, start: 0, end: 1, text: '   ' },
    { id: 2, start: 1, end: 3, text: 'Ravi   will   send   it.' },
  ])
  assert.equal(result.length, 1)
  assert.equal(result[0].text, 'Ravi will send it.')
})

test('does not split decimals and handles missing segments', () => {
  const result = splitSentences([{ id: 3, start: 5, end: 9, text: 'Use version 3.5 today.' }])
  assert.equal(result.length, 1)
  assert.deepEqual(splitSentences(undefined), [])
})
test('does not split after titles', () => {
  const r = splitSentences([{ id: 1, start: 0, end: 3, text: 'Dr. Rao will send the report.' }])
  assert.equal(r.length, 1)
  assert.equal(r[0].text, 'Dr. Rao will send the report.')
  assert.equal(
    splitSentences([{ id: 2, start: 0, end: 3, text: 'Dr. Rao and Mr. Shah met Prof. Iyer.' }]).length,
    1
  )
})

test('does not split after e.g. or i.e.', () => {
  const r = splitSentences([
    { id: 1, start: 0, end: 5, text: 'Use e.g. the new form. Then i.e. the old one is retired.' },
  ])
  assert.equal(r.length, 2)
})

test('keeps emails, URLs and version numbers intact', () => {
  const r = splitSentences([
    { id: 1, start: 0, end: 5, text: 'Email ravi@example.com about version 2.1.3 at https://example.com/a.b today.' },
  ])
  assert.equal(r.length, 1)
})

test('splits on the Hindi danda and preserves Unicode', () => {
  const r = splitSentences([{ id: 1, start: 0, end: 5, text: 'रवि रिपोर्ट भेजेगा। We will meet on Monday.' }])
  assert.equal(r.length, 2)
  assert.equal(r[0].text, 'रवि रिपोर्ट भेजेगा।')
  assert.equal(r[1].text, 'We will meet on Monday.')
})