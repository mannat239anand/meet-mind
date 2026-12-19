import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from './text.js'

test('curly apostrophes become straight ones', () => {
  assert.equal(normalize('I’ll send it'), "I'll send it")
})

test('Devanagari text is preserved', () => {
  assert.equal(normalize('रवि रिपोर्ट भेजेगा।'), 'रवि रिपोर्ट भेजेगा।')
})

test('zero-width characters are removed', () => {
  assert.equal(normalize('a\u200Bb'), 'ab')
})

test('missing input gives an empty string', () => {
  assert.equal(normalize(undefined), '')
})