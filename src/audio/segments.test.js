import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSegments } from './segments.js'

test('keeps zero as a valid start time and numbers ids from 1', () => {
  const { segments } = buildSegments([
    { text: ' Hello there. ', timestamp: [0, 2.5] },
    { text: 'Second part.', timestamp: [2.5, 4] },
  ])
  assert.deepEqual(segments, [
    { id: 1, start: 0, end: 2.5, text: 'Hello there.' },
    { id: 2, start: 2.5, end: 4, text: 'Second part.' },
  ])
})

test('uses the duration when the last end time is missing', () => {
  const { segments } = buildSegments([{ text: 'Last words', timestamp: [5, null] }], 8)
  assert.equal(segments[0].end, 8)
})

test('drops empty chunks and handles no input', () => {
  assert.deepEqual(buildSegments([{ text: '   ', timestamp: [0, 1] }]).segments, [])
  assert.deepEqual(buildSegments(undefined), { segments: [], transcript: '' })
})