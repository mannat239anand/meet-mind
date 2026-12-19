import { pipeline } from '@huggingface/transformers'
import { MODEL_REPOSITORIES } from './config.js'

const SAMPLE_RATE = 16000
let activePipelineKey = null
let activePipelinePromise = null
let activePipeline = null
let queue = Promise.resolve()
let lastReportedProgress = -1

function reportProgress(requestId, text) {
  self.postMessage({ type: 'progress', requestId, text })
}

async function releaseActivePipeline() {
  const active = activePipeline
  activePipelineKey = null
  activePipelinePromise = null
  activePipeline = null
  if (active) await active.dispose()
}

function getTranscriber(model, device, requestId) {
  const modelId = MODEL_REPOSITORIES[model]
  if (!modelId) throw new RangeError(`Unsupported Whisper model: ${model}`)

  const key = `${modelId}:${device}`
  if (activePipelineKey === key && activePipelinePromise) return activePipelinePromise

  return releaseActivePipeline().then(() => {
    lastReportedProgress = -1
    activePipelineKey = key
    activePipelinePromise = pipeline('automatic-speech-recognition', modelId, {
      device,
      dtype: 'q8',
      progress_callback: (progress) => {
        if (progress.status !== 'progress_total' || typeof progress.progress !== 'number') return
        const percent = Math.min(100, Math.floor(progress.progress / 5) * 5)
        if (lastReportedProgress === percent) return
        lastReportedProgress = percent
        reportProgress(requestId, `Downloading ${model} model… ${percent}%`)
      },
    })
      .then((transcriber) => {
        activePipeline = transcriber
        return transcriber
      })
      .catch((error) => {
        if (activePipelineKey === key) {
          activePipelineKey = null
          activePipelinePromise = null
          activePipeline = null
        }
        throw error
      })

    return activePipelinePromise
  })
}

async function selectDevice(requestId) {
  if (typeof navigator === 'undefined' || !navigator.gpu) {
    reportProgress(requestId, 'WebGPU unavailable; using WASM/CPU.')
    return 'wasm'
  }

  try {
    if (await navigator.gpu.requestAdapter()) return 'webgpu'
  } catch (error) {
    reportProgress(requestId, `WebGPU adapter failed (${error.message}); using WASM/CPU.`)
    return 'wasm'
  }

  reportProgress(requestId, 'No WebGPU adapter available; using WASM/CPU.')
  return 'wasm'
}

async function detectLanguage(transcriber, audio) {
  const sample = audio.subarray(0, SAMPLE_RATE * 30)
  const { input_features } = await transcriber.processor(sample)
  const generated = await transcriber.model.generate({
    inputs: input_features,
    decoder_input_ids: [transcriber.model.config.decoder_start_token_id],
    max_new_tokens: 1,
  })
  const languageTokenId = Number(generated[0].tolist().at(-1))
  const entry = Object.entries(transcriber.model.generation_config.lang_to_id ?? {}).find(
    ([, id]) => id === languageTokenId,
  )
  if (!entry) throw new Error('Whisper did not produce a recognized language token.')
  return entry[0].slice(2, -2)
}

async function runTranscription({ requestId, audio, language }, model, device) {
  reportProgress(requestId, `Loading ${model} model on ${device === 'webgpu' ? 'WebGPU' : 'WASM/CPU'}…`)
  const transcriber = await getTranscriber(model, device, requestId)
  const whisperLanguage =
    language === 'english' ? 'english' : language === 'hindi' ? 'hindi' : await detectLanguage(transcriber, audio)
  reportProgress(requestId, `Transcribing with the ${whisperLanguage} language prompt locally…`)

  const output = await transcriber(audio, {
    language: whisperLanguage,
    task: 'transcribe',
    return_timestamps: true,
    chunk_length_s: 30,
    stride_length_s: 5,
  })
  return { chunks: output.chunks ?? [], language: output.language ?? null }
}

async function transcribe(data) {
  const model = data.model ?? 'base'
  if (!MODEL_REPOSITORIES[model]) {
    self.postMessage({ type: 'error', requestId: data.requestId, message: `Unsupported Whisper model: ${model}` })
    return
  }

  try {
    let device = await selectDevice(data.requestId)
    try {
      const result = await runTranscription(data, model, device)
      self.postMessage({ type: 'result', requestId: data.requestId, model: MODEL_REPOSITORIES[model], ...result })
    } catch (webgpuError) {
      if (device !== 'webgpu') throw webgpuError

      reportProgress(
        data.requestId,
        `WebGPU failed (${webgpuError.message}); retrying this model on WASM/CPU…`,
      )
      await releaseActivePipeline()
      device = 'wasm'
      const result = await runTranscription(data, model, device)
      self.postMessage({ type: 'result', requestId: data.requestId, model: MODEL_REPOSITORIES[model], ...result })
    }
  } catch (error) {
    self.postMessage({ type: 'error', requestId: data.requestId, message: error?.message ?? String(error) })
  }
}

self.onmessage = ({ data }) => {
  if (data.type !== 'transcribe') return
  queue = queue.then(() => transcribe(data))
}
