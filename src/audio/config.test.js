import test from 'node:test'
import assert from 'node:assert/strict'
import { MODEL_REPOSITORIES, normalizeTranscriptionOptions } from './config.js'

test('defaults to the base model and automatic language selection', () => {
  assert.deepEqual(normalizeTranscriptionOptions(), { model: 'base', language: 'auto' })
  assert.equal(MODEL_REPOSITORIES.base, 'Xenova/whisper-base')
})

test('accepts each available model and explicit language setting', () => {
  assert.deepEqual(normalizeTranscriptionOptions({ model: 'small', language: 'hindi' }), {
    model: 'small',
    language: 'hindi',
  })
  assert.deepEqual(normalizeTranscriptionOptions({ model: 'tiny', language: 'english' }), {
    model: 'tiny',
    language: 'english',
  })
})

test('rejects unknown model and language settings', () => {
  assert.throws(() => normalizeTranscriptionOptions({ model: 'large' }), RangeError)
  assert.throws(() => normalizeTranscriptionOptions({ language: 'french' }), RangeError)
  assert.throws(() => normalizeTranscriptionOptions('hindi'), TypeError)
})
