import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSegments } from './segments.js'

test('preserves speakers, keeps zero, and assigns unique numeric ids from 1', () => {
  const { segments } = buildSegments([
    { text: ' Hello there. ', timestamp: [0, 2.5], speaker: 'Speaker 1' },
    { text: 'Second part.', timestamp: [2.5, 4], speaker: null },
  ])
  assert.deepEqual(segments, [
    { id: 1, start: 0, end: 2.5, text: 'Hello there.', speaker: 'Speaker 1' },
    { id: 2, start: 2.5, end: 4, text: 'Second part.', speaker: null },
  ])
})

test('uses the duration when the last end time is missing', () => {
  const { segments } = buildSegments([{ text: 'Last words', timestamp: [5, null] }], 8)
  assert.equal(segments[0].end, 8)
})

test('clamps invalid negative times and ensures end is not before start', () => {
  const { segments } = buildSegments([
    { text: 'Negative start', timestamp: [-3, -1] },
    { text: 'Reversed interval', timestamp: [7, 4] },
    { text: 'Missing times', timestamp: [null, null] },
  ])
  assert.deepEqual(
    segments.map(({ start, end }) => [start, end]),
    [
      [0, 0],
      [7, 7],
      [7, 7],
    ],
  )
})

test('caps model timestamps at the supplied audio duration', () => {
  const { segments } = buildSegments([{ text: 'Beyond the audio', timestamp: [0, 25.5] }], 10.95)
  assert.equal(segments[0].end, 10.95)
})

test('sorts segments chronologically and renumbers after sorting', () => {
  const { segments } = buildSegments([
    { text: 'Later', timestamp: [8, 9] },
    { text: 'Earlier', timestamp: [1, 2] },
    { text: 'Same start, later end', timestamp: [1, 3] },
  ])
  assert.deepEqual(
    segments.map(({ id, start, end, text }) => ({ id, start, end, text })),
    [
      { id: 1, start: 1, end: 2, text: 'Earlier' },
      { id: 2, start: 1, end: 3, text: 'Same start, later end' },
      { id: 3, start: 8, end: 9, text: 'Later' },
    ],
  )
})

test('drops empty chunks and preserves Unicode and Hindi text', () => {
  const { segments, transcript } = buildSegments([
    { text: '   ', timestamp: [0, 1] },
    { text: 'नमस्ते दुनिया', timestamp: [0, 2] },
  ])
  assert.deepEqual(segments, [
    { id: 1, start: 0, end: 2, text: 'नमस्ते दुनिया', speaker: null },
  ])
  assert.equal(transcript, 'नमस्ते दुनिया')
  assert.deepEqual(buildSegments(undefined), { segments: [], transcript: '' })
})

test('removes exact and partial repeated text only when timestamps overlap', () => {
  const { segments } = buildSegments([
    { text: 'The meeting starts now', timestamp: [0, 3] },
    { text: 'the meeting starts now.', timestamp: [2, 4] },
    { text: 'starts now, with an update', timestamp: [2.5, 5] },
    { text: 'The meeting starts now', timestamp: [6, 8] },
  ])
  assert.deepEqual(
    segments.map(({ id, start, text }) => ({ id, start, text })),
    [
      { id: 1, start: 0, text: 'The meeting starts now' },
      { id: 2, start: 2.5, text: 'with an update' },
      { id: 3, start: 6, text: 'The meeting starts now' },
    ],
  )
})
