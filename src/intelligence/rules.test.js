import test from 'node:test'
import assert from 'node:assert/strict'
import { isQuestion, isCommitment } from './rules.js'

test('detects a question mark', () => {
  assert.equal(isQuestion('Who owns the venue?'), true)
})

test('detects a question with no punctuation', () => {
  assert.equal(isQuestion('who is booking the venue'), true)
})

test('a statement is not a question', () => {
  assert.equal(isQuestion('Ravi will book the venue.'), false)
})

test('empty or missing text is not a question', () => {
  assert.equal(isQuestion(''), false)
  assert.equal(isQuestion(undefined), false)
})
test('detects a plain commitment', () => {
  assert.equal(isCommitment('Ravi will send the notes by Friday.'), true)
  assert.equal(isCommitment("I'll book the venue."), true)
})

test('a negated promise is not a commitment', () => {
  assert.equal(isCommitment('Ravi will not send the notes.'), false)
  assert.equal(isCommitment("Ravi won't send the notes."), false)
})

test('an uncertain promise is not a commitment', () => {
  assert.equal(isCommitment('Maybe Ravi will send the notes.'), false)
})

test('a question is not a commitment', () => {
  assert.equal(isCommitment('Who will send the notes?'), false)
})

test('an ordinary statement is not a commitment', () => {
  assert.equal(isCommitment('We talked about the budget.'), false)
})