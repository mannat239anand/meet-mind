import test from 'node:test'
import assert from 'node:assert/strict'
import { findDeadline } from './dates.js'

// 2026-12-19 is a Saturday.
test('resolves a weekday from the meeting date', () => {
  assert.equal(findDeadline('Ravi will send it by Friday.', '2026-12-19'), '2026-12-25')
})

test('resolves tomorrow from the meeting date', () => {
  assert.equal(findDeadline('Send it tomorrow.', '2026-12-19'), '2026-12-20')
})

test('a different meeting date gives a different answer', () => {
  assert.equal(findDeadline('Send it tomorrow.', '2026-12-23'), '2026-12-24')
})

test('a written date rolls forward to the next occurrence', () => {
  assert.equal(findDeadline('Finish by 5 January.', '2026-12-19'), '2027-01-05')
})

test('no date in the sentence gives null', () => {
  assert.equal(findDeadline('Ravi will send the notes.', '2026-12-19'), null)
})

test('a bad meeting date gives null', () => {
  assert.equal(findDeadline('Send it tomorrow.', 'not a date'), null)
  assert.equal(findDeadline('Send it tomorrow.', undefined), null)
})