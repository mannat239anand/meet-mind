import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateScore } from './scoring.js'

const full = { owner: 'Ravi', deadline: '2026-12-25', status: 'pending' }
const empty = { owner: null, deadline: null, status: 'pending' }

test('no tasks gives null', () => {
  assert.equal(calculateScore([]), null)
  assert.equal(calculateScore(undefined), null)
})

test('a task with only an owner earns 50', () => {
  assert.equal(calculateScore([{ owner: 'Ravi', deadline: null }]), 50)
})

test('both fields is 100 and neither is 0', () => {
  assert.equal(calculateScore([full]), 100)
  assert.equal(calculateScore([empty]), 0)
})

test('blank and placeholder owners do not count', () => {
  assert.equal(calculateScore([{ owner: '   ', deadline: null }]), 0)
  assert.equal(calculateScore([{ owner: 'Unassigned', deadline: null }]), 0)
  assert.equal(calculateScore([{ owner: 'TBD', deadline: null }]), 0)
})

test('an impossible or badly formatted deadline does not count', () => {
  assert.equal(calculateScore([{ owner: null, deadline: '2026-02-30' }]), 0)
  assert.equal(calculateScore([{ owner: null, deadline: 'Friday' }]), 0)
})

test('completion status does not change the score', () => {
  assert.equal(calculateScore([{ ...full, status: 'done' }]), 100)
  assert.equal(calculateScore([{ owner: 'Ravi', deadline: null, status: 'done' }]), 50)
})

test('averages across several tasks', () => {
  assert.equal(calculateScore([full, empty]), 50)
  assert.equal(calculateScore([full, { owner: 'Priya', deadline: null }]), 75)
})
