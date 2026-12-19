// Only used by the isolated workspace test build. Never imported by the normal app.
import { buildSegments } from '../../src/audio/segments.js'

export async function startRecording() { throw new Error('Use a fictional file in this test.') }
export async function getModelStatus() {
  return { cached: localStorage.getItem('test-model-ready') === 'true' }
}
export async function prepareModel(_model, progress) {
  progress('Preparing test model')
  localStorage.setItem('test-model-ready', 'true')
  return getModelStatus()
}
export async function transcribeAudio(blob) {
  globalThis.__testTranscriptions = (globalThis.__testTranscriptions || 0) + 1
  const chunks = JSON.parse(await blob.text())
  return { ...buildSegments(chunks, 30), duration: 30, language: 'en' }
}
