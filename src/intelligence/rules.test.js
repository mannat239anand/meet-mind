import test from 'node:test'
import assert from 'node:assert/strict'
import { isQuestion, isCommitment, findOwner, isDecision, isNegated, commitmentClauses, isFirstPerson, resolveOwner, addressedRequestOwner, hasHedgedDeadline } from './rules.js'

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
test('negation affects only its own clause', () => {
  assert.equal(isCommitment("Ravi won't present, but Asha will send the notes."), true)
  assert.deepEqual(commitmentClauses("Ravi won't present, but Asha will send the notes."), [
    'Asha will send the notes.',
  ])
  assert.deepEqual(commitmentClauses('I will send the report, not the slides.'), [
    'I will send the report',
  ])
})

test('uncertainty affects only its own clause', () => {
  assert.deepEqual(
    commitmentClauses('Maybe we can meet on Monday, but I will send the agenda today.'),
    ['I will send the agenda today.']
  )
})

test('conditional and uncertain promises are not commitments', () => {
  assert.equal(isCommitment('Ravi will send the file if we get approval.'), false)
  assert.equal(isCommitment('I might complete the presentation tomorrow.'), false)
  assert.equal(isCommitment('We could finish the report by Friday.'), false)
})

test('several commitments in one sentence are all found', () => {
  assert.deepEqual(
    commitmentClauses('Ravi will send the notes, and Priya will book the venue.'),
    ['Ravi will send the notes', 'Priya will book the venue.']
  )
  assert.deepEqual(commitmentClauses('Who will send the report?'), [])
})
test('predictions, observations and scheduled events are not commitments', () => {
  for (const s of [
    'The server will be offline tomorrow.',
    'Next Friday will be a holiday.',
    'We are going to Delhi.',
    'The meeting will start at 10 AM.',
  ]) {
    assert.equal(isCommitment(s), false, s)
  }
})

test('real commitments and obligations still work', () => {
  for (const s of [
    'Ravi will send the notes by Friday.',
    "I'll book the venue.",
    'We are going to send the invoice today.',
    'Someone needs to update the budget.',
    'The report must be sent by Friday.',
    'The client will send the contract.',
  ]) {
    assert.equal(isCommitment(s), true, s)
  }
})

test('a participant name can be the subject after "The"', () => {
  assert.equal(isCommitment('The new hire Meera will send the notes.', ['Meera']), true)
  assert.equal(isCommitment('The new hire Meera will send the notes.'), false)
})

test('recognises questions, with and without punctuation', () => {
  for (const s of [
    'Who will send the report?',
    'Can Ravi finish the presentation?',
    'When is the next meeting?',
    'Who is booking the venue',
    'when will we meet',
  ]) {
    assert.equal(isQuestion(s), true, s)
  }
})

test('statements that start with a question word are not questions', () => {
  for (const s of [
    'When the review ends, I will email the notes.',
    'Will Smith will email the notes.',
    'Do not send the invoice.',
    "Don't send the invoice.",
  ]) {
    assert.equal(isQuestion(s), false, s)
  }
})

test('the same statements without punctuation are still not questions', () => {
  for (const s of [
    'When the review ends, I will email the notes',
    'When the review ends I will email the notes',
    'Will Smith will email the notes',
    'Do not send the invoice',
  ]) {
    assert.equal(isQuestion(s), false, s)
  }
})
test('recognises first-person promises', () => {
  for (const s of ["I'll send the notes.", 'I will book it', 'i will book it', 'Okay, I will book it', "So I'll send it"]) {
    assert.equal(isFirstPerson(s), true, s)
  }
  for (const s of ['Ravi will send it', 'We will send it', 'I.T. will send it', 'Ice will melt', '']) {
    assert.equal(isFirstPerson(s), false, s)
  }
})

test('a first-person owner comes from a speaker who is a participant', () => {
  assert.equal(resolveOwner("I'll send the notes.", ['Ravi', 'Priya'], 'Priya'), 'Priya')
  assert.equal(resolveOwner("I'll send the notes.", ['Ravi', 'Priya'], 'priya'), 'Priya')
  assert.equal(resolveOwner('I’ll send the notes.', ['Ravi', 'Priya'], ' Ravi '), 'Ravi')
})

test('an unknown, missing or non-participant speaker leaves the owner null', () => {
  assert.equal(resolveOwner("I'll send the notes.", ['Ravi'], 'Speaker 1'), null)
  assert.equal(resolveOwner("I'll send the notes.", ['Ravi'], undefined), null)
  assert.equal(resolveOwner("I'll send the notes.", ['Ravi'], null), null)
  assert.equal(resolveOwner("I'll send the notes.", ['Ravi'], ''), null)
  assert.equal(resolveOwner("I'll send the notes.", [], 'Ravi'), null)
})

test('in a first-person promise the speaker is the owner, not the person mentioned', () => {
  assert.equal(resolveOwner("I'll ask Priya to send it.", ['Ravi', 'Priya'], 'Ravi'), 'Ravi')
  assert.equal(resolveOwner("I'll ask Priya to send it.", ['Ravi', 'Priya']), null)
})

test('third-person and "we" clauses ignore the speaker', () => {
  assert.equal(resolveOwner('Asha will send the notes.', ['Ravi', 'Asha'], 'Ravi'), 'Asha')
  assert.equal(resolveOwner('Someone will send the notes.', ['Ravi', 'Asha'], 'Ravi'), null)
  assert.equal(resolveOwner("We'll send the notes.", ['Ravi'], 'Ravi'), null)
})
test('a named participant asked to do something owns the task', () => {
  const people = ['Riya', 'Ravi']
  for (const s of [
    'Riya, can you send the report?',
    'riya can you send the report',
    'Okay Riya, could you please send the report by Friday.',
    'Riya, please send the report.',
    'Riya, you need to send the report.',
  ]) {
    assert.equal(addressedRequestOwner(s, people), 'Riya', s)
  }
  assert.equal(addressedRequestOwner('Ravi Kumar, can you send it?', ['Ravi', 'Ravi Kumar']), 'Ravi Kumar')
})

test('requests without a named addressee, or not real tasks, give null', () => {
  const people = ['Riya', 'Ravi']
  for (const s of [
    'Can you send the report?',
    'Can Riya send the report?',
    'Riya will send the report.',
    'Riya, can you hear me?',
    'Riya, please do not send the report.',
    'Riya, can you send it if you have time?',
    'Riyaz, can you send it?',
    'Riya, thanks for the report.',
  ]) {
    assert.equal(addressedRequestOwner(s, people), null, s)
  }
})
test('a hedge right before a date doubts the date, not the promise', () => {
  assert.equal(isCommitment('Ravi will send the notes maybe by Friday.'), true)
  assert.equal(isCommitment('Ravi will send the notes perhaps tomorrow.'), true)
  assert.equal(isCommitment('Ravi will send the notes hopefully by Friday.'), true)
  assert.equal(isCommitment('Maybe Ravi will send the notes by Friday.'), false)
  assert.equal(isCommitment('Ravi will probably send the notes by Friday.'), false)
})

test('detects a hedged deadline', () => {
  for (const s of [
    'Ravi will send it maybe by Friday.',
    'Ravi will send it perhaps tomorrow.',
    'Hopefully by Monday.',
    'Ravi will send it probably on Friday.',
  ]) {
    assert.equal(hasHedgedDeadline(s), true, s)
  }
  for (const s of ['Ravi will send it by Friday.', 'Maybe Ravi will send it by Friday.', '', undefined]) {
    assert.equal(hasHedgedDeadline(s), false, String(s))
  }
})