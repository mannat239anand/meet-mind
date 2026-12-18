import test from 'node:test'
import assert from 'node:assert/strict'
import { isQuestion, isCommitment, findOwner, isDecision, isNegated } from './rules.js'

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
test('finds the named owner', () => {
  assert.equal(findOwner('Ravi will send the notes.', ['Ravi', 'Priya']), 'Ravi')
  assert.equal(findOwner('ravi will send the notes.', ['Ravi', 'Priya']), 'Ravi')
})

test('unknown speaker stays null', () => {
  assert.equal(findOwner('Someone will send the notes.', ['Ravi', 'Priya']), null)
  assert.equal(findOwner("I'll send the notes.", ['Ravi', 'Priya']), null)
})

test('overlapping names pick the longer match', () => {
  assert.equal(findOwner('Ravi Kumar will send it.', ['Ravi', 'Ravi Kumar']), 'Ravi Kumar')
})

test('two people named is ambiguous, so null', () => {
  assert.equal(findOwner('Ravi will ask Priya to send it.', ['Ravi', 'Priya']), null)
})

test('no participants gives null', () => {
  assert.equal(findOwner('Ravi will send it.', []), null)
})
test('recognises a confirmed decision', () => {
  assert.equal(isDecision('We decided to launch on Monday.'), true)
  assert.equal(isDecision('We all agreed on the budget.'), true)
  assert.equal(isDecision("That's settled."), true)
})

test('questions, negation and uncertainty are not decisions', () => {
  assert.equal(isDecision('Should we decide on the budget?'), false)
  assert.equal(isDecision('We have not decided yet.'), false)
  assert.equal(isDecision('Maybe we should agree on a venue.'), false)
})

test('a plain commitment is not a decision', () => {
  assert.equal(isDecision('Ravi will send the notes.'), false)
})
test('curly and straight apostrophes classify the same', () => {
  assert.equal(isCommitment("I'll send the report."), true)
  assert.equal(isCommitment('I’ll send the report.'), true)
  assert.equal(isNegated("Ravi won't attend."), true)
  assert.equal(isNegated('Ravi won’t attend.'), true)
  assert.equal(isCommitment("Ravi doesn't need to resend the file."), false)
  assert.equal(isCommitment('Ravi doesn’t need to resend the file.'), false)
})