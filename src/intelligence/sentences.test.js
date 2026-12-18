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