import { decodeToMono16k } from './decode.js'
import { MODEL_REPOSITORIES, normalizeTranscriptionOptions } from './config.js'
import { startRecording } from './recorder.js'
import { buildSegments } from './segments.js'

let worker = null
let nextRequest = 1

function now() {
  return globalThis.performance?.now?.() ?? Date.now()
}

function hasAudibleSignal(audio) {
  const windowSize = 16000
  for (let offset = 0; offset < audio.length; offset += windowSize) {
    const window = audio.subarray(offset, Math.min(offset + windowSize, audio.length))
    let sumSquares = 0
    for (const sample of window) sumSquares += sample * sample
    if (Math.sqrt(sumSquares / window.length) > 0.0001) return true
  }
  return false
}

function getWorker() {
  if (!worker) worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  return worker
}

function requestWorker(type, payload, onProgress = () => {}) {
  const w = getWorker()
  const requestId = nextRequest++
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener('message', onMessage)
      w.removeEventListener('error', onError)
    }
    const onMessage = ({ data }) => {
      if (data.requestId !== requestId) return
      if (data.type === 'progress') {
        onProgress(data.text)
      } else if (data.type === 'result') {
        cleanup()
        resolve(data.result ?? data)
      } else if (data.type === 'error') {
        cleanup()
        reject(new Error(data.message))
      }
    }
    const onError = () => {
      cleanup()
      if (worker === w) {
        w.terminate()
        worker = null
      }
      reject(new Error('The transcription worker stopped unexpectedly.'))
    }
    w.addEventListener('message', onMessage)
    w.addEventListener('error', onError)
    try {
      w.postMessage({ type, requestId, ...payload })
    } catch (error) {
      cleanup()
      reject(error)
    }
  })
}

export { startRecording }

export function getModelStatus(model = 'base') {
  const { model: selectedModel } = normalizeTranscriptionOptions({ model })
  return requestWorker('cache-status', { model: selectedModel })
}

export function prepareModel(model = 'base', onProgress = () => {}) {
  const { model: selectedModel } = normalizeTranscriptionOptions({ model })
  if (typeof onProgress !== 'function') {
    throw new TypeError('onProgress must be a function.')
  }
  return requestWorker('prepare', { model: selectedModel }, onProgress)
}

export function deleteModelCache(model = 'base') {
  const { model: selectedModel } = normalizeTranscriptionOptions({ model })
  return requestWorker('cache-delete', { model: selectedModel })
}

export async function transcribeAudio(blob, onProgress = () => {}, options = {}) {
  const startedAt = now()
  const { model, language } = normalizeTranscriptionOptions(options)
  onProgress('Reading audio…')
  const { audio, duration } = await decodeToMono16k(blob)
  if (!hasAudibleSignal(audio)) {
    onProgress('Audio is silent; skipping transcription.')
    return {
      transcript: '',
      duration,
      language: null,
      segments: [],
      model: MODEL_REPOSITORIES[model],
      languageSetting: language,
      processingTimeMs: now() - startedAt,
    }
  }

  const w = getWorker()
  const requestId = nextRequest++
  const { chunks, language: detectedLanguage, model: modelId } = await new Promise((resolve, reject) => {
    const cleanup = () => {
      w.removeEventListener('message', onMessage)
      w.removeEventListener('error', onError)
    }
    const onMessage = ({ data }) => {
      if (data.requestId !== requestId) return
      if (data.type === 'progress') {
        onProgress(data.text)
      } else if (data.type === 'result') {
        cleanup()
        resolve(data)
      } else if (data.type === 'error') {
        cleanup()
        reject(
          new Error(
            `Transcription failed: ${data.message}. If the model did not download, check your connection and try again.`,
          ),
        )
      }
    }
    const onError = () => {
      cleanup()
      if (worker === w) {
        w.terminate()
        worker = null
      }
      reject(new Error('The transcription worker stopped unexpectedly.'))
    }
    w.addEventListener('message', onMessage)
    w.addEventListener('error', onError)
    try {
      w.postMessage({ type: 'transcribe', requestId, audio, model, language }, [audio.buffer])
    } catch (error) {
      cleanup()
      reject(error)
    }
  })

  const { segments, transcript } = buildSegments(chunks, duration)
  return {
    transcript,
    duration,
    language: detectedLanguage ?? null,
    segments,
    model: modelId,
    languageSetting: language,
    processingTimeMs: now() - startedAt,
  }
}
