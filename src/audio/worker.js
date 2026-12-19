import { env, pipeline } from '@huggingface/transformers'
import { MODEL_REPOSITORIES } from './config.js'
import {
  deleteModelCacheEntries,
  inspectModelCache,
  offlineModelMessage,
} from './model-cache.js'

const SAMPLE_RATE = 16000
let activePipelineKey = null
let activePipelinePromise = null
let activePipeline = null
let queue = Promise.resolve()
let lastReportedProgress = -1
const initialWasmPaths = env.backends.onnx.wasm.wasmPaths
const runtimeAssetUrls = env.useWasmCache
  ? typeof initialWasmPaths === 'object'
    ? [initialWasmPaths.mjs, initialWasmPaths.wasm].filter(Boolean)
    : []
  : []

function reportProgress(requestId, text) {
  self.postMessage({ type: 'progress', requestId, text })
}

function getModelStatus(model) {
  return inspectModelCache({
    model,
    cacheName: env.cacheKey,
    cacheStorage: globalThis.caches,
    runtimeUrls: runtimeAssetUrls,
    baseUrl: globalThis.location?.href,
    enabled: env.useBrowserCache,
  })
}

async function clearModelAndRuntimeCache(model) {
  return deleteModelCacheEntries({
    model,
    cacheName: env.cacheKey,
    cacheStorage: globalThis.caches,
    runtimeUrls: runtimeAssetUrls,
    baseUrl: globalThis.location?.href,
    includeRuntime: true,
  })
}

async function releaseActivePipeline() {
  const active = activePipeline
  activePipelineKey = null
  activePipelinePromise = null
  activePipeline = null
  if (active) await active.dispose()
}

function pipelineOptions(model, requestId, reportDownloads) {
  return {
    dtype: 'q8',
    progress_callback: (progress) => {
      if (!reportDownloads) return
      if (progress.status !== 'progress_total' || typeof progress.progress !== 'number') return
      const percent = Math.min(100, Math.floor(progress.progress / 5) * 5)
      if (lastReportedProgress === percent) return
      lastReportedProgress = percent
      reportProgress(requestId, `Downloading ${model} model… ${percent}%`)
    },
  }
}

async function loadPipeline(model, device, requestId) {
  const status = await getModelStatus(model)
  lastReportedProgress = -1
  return pipeline('automatic-speech-recognition', MODEL_REPOSITORIES[model], {
    ...pipelineOptions(model, requestId, !status.cached),
    device,
  })
}

async function loadPipelineWithRecovery(model, device, requestId) {
  try {
    return await loadPipeline(model, device, requestId)
  } catch (firstError) {
    if (device === 'webgpu') throw firstError

    const status = await getModelStatus(model)
    if (globalThis.navigator?.onLine === false) {
      if (!status.modelCached) {
        await deleteModelCacheEntries({
          model,
          cacheName: env.cacheKey,
          cacheStorage: globalThis.caches,
          runtimeUrls: runtimeAssetUrls,
          baseUrl: globalThis.location?.href,
        })
      }
      throw new Error(
        offlineModelMessage(status) ??
          `Cached model files could not be loaded offline. Reconnect and preload the model. ${firstError.message}`,
      )
    }

    reportProgress(
      requestId,
      'A download was interrupted or cached files were invalid. Clearing partial model/runtime files and retrying once…',
    )
    await clearModelAndRuntimeCache(model)
    try {
      return await loadPipeline(model, device, requestId)
    } catch (retryError) {
      await clearModelAndRuntimeCache(model)
      throw new Error(
        `The retry failed and partial cache entries were cleared. Check your internet connection and preload again. ${retryError.message}`,
        { cause: retryError },
      )
    }
  }
}

function getTranscriber(model, device, requestId) {
  const modelId = MODEL_REPOSITORIES[model]
  if (!modelId) throw new RangeError(`Unsupported Whisper model: ${model}`)

  const key = `${modelId}:${device}`
  if (activePipelineKey === key && activePipelinePromise) return activePipelinePromise

  return releaseActivePipeline().then(() => {
    lastReportedProgress = -1
    activePipelineKey = key
    activePipelinePromise = loadPipelineWithRecovery(model, device, requestId)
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

async function requireOfflineAssets(model) {
  if (globalThis.navigator?.onLine !== false) return
  const status = await getModelStatus(model)
  const message = offlineModelMessage(status)
  if (message) {
    if (status.cacheAvailable && !status.modelCached) {
      await deleteModelCacheEntries({
        model,
        cacheName: env.cacheKey,
        cacheStorage: globalThis.caches,
        runtimeUrls: runtimeAssetUrls,
        baseUrl: globalThis.location?.href,
      })
    }
    throw new Error(message)
  }
}

async function transcribe(data) {
  const model = data.model ?? 'base'
  if (!MODEL_REPOSITORIES[model]) {
    self.postMessage({ type: 'error', requestId: data.requestId, message: `Unsupported Whisper model: ${model}` })
    return
  }

  try {
    await requireOfflineAssets(model)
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

async function prepare(data) {
  const model = data.model ?? 'base'
  if (!Object.hasOwn(MODEL_REPOSITORIES, model)) {
    throw new RangeError(`Unsupported Whisper model: ${model}`)
  }

  const initialStatus = await getModelStatus(model)
  if (globalThis.navigator?.onLine === false) {
    const message = offlineModelMessage(initialStatus)
    if (message) throw new Error(message)
  }

  reportProgress(
    data.requestId,
    initialStatus.cached
      ? `${model} model and ONNX Runtime are already cached in this browser.`
      : `Preparing ${model} for offline use. Internet is needed for the first download.`,
  )
  let device = await selectDevice(data.requestId)
  try {
    await getTranscriber(model, device, data.requestId)
  } catch (error) {
    if (device !== 'webgpu') throw error
    reportProgress(data.requestId, `WebGPU failed (${error.message}); preparing the model on WASM/CPU…`)
    await releaseActivePipeline()
    device = 'wasm'
    await getTranscriber(model, device, data.requestId)
  }

  const status = await getModelStatus(model)
  if (!status.cached) {
    throw new Error(
      'The model loaded, but not every model and ONNX Runtime file was persisted. Offline use is not ready.',
    )
  }
  reportProgress(data.requestId, `${model} and ONNX Runtime are cached for offline use.`)
  self.postMessage({ type: 'result', requestId: data.requestId, result: status })
}

async function handleCacheStatus(data) {
  const model = data.model ?? 'base'
  if (!Object.hasOwn(MODEL_REPOSITORIES, model)) {
    throw new RangeError(`Unsupported Whisper model: ${model}`)
  }
  self.postMessage({ type: 'result', requestId: data.requestId, result: await getModelStatus(model) })
}

async function deleteModelCache(data) {
  const model = data.model ?? 'base'
  if (!Object.hasOwn(MODEL_REPOSITORIES, model)) {
    throw new RangeError(`Unsupported Whisper model: ${model}`)
  }
  if (activePipelineKey?.startsWith(`${MODEL_REPOSITORIES[model]}:`)) {
    await releaseActivePipeline()
  }
  const deleted = await deleteModelCacheEntries({
    model,
    cacheName: env.cacheKey,
    cacheStorage: globalThis.caches,
    runtimeUrls: runtimeAssetUrls,
    baseUrl: globalThis.location?.href,
  })
  const status = await getModelStatus(model)
  self.postMessage({ type: 'result', requestId: data.requestId, result: { ...deleted, status } })
}

async function handleMessage(data) {
  try {
    if (data.type === 'transcribe') return await transcribe(data)
    if (data.type === 'prepare') return await prepare(data)
    if (data.type === 'cache-status') return await handleCacheStatus(data)
    if (data.type === 'cache-delete') return await deleteModelCache(data)
  } catch (error) {
    self.postMessage({
      type: 'error',
      requestId: data.requestId,
      message: error?.message ?? String(error),
    })
  }
}

self.onmessage = ({ data }) => {
  if (!['transcribe', 'prepare', 'cache-status', 'cache-delete'].includes(data.type)) return
  queue = queue.then(() => handleMessage(data))
}
