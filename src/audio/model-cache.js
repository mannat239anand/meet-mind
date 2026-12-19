import { MODEL_REPOSITORIES } from './config.js'

export const TRANSFORMERS_CACHE_NAME = 'transformers-cache'

export const MODEL_CACHE_FILES = Object.freeze([
  'config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
  'generation_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'preprocessor_config.json',
])

export function getModelCacheUrls(model, remoteHost = 'https://huggingface.co/') {
  const modelId = MODEL_REPOSITORIES[model]
  if (!modelId) throw new RangeError(`Unsupported Whisper model: ${model}`)

  return MODEL_CACHE_FILES.map(
    (file) => new URL(`${modelId}/resolve/main/${file}`, remoteHost).href,
  )
}

function normalizeUrls(urls, baseUrl) {
  return urls.filter(Boolean).map((url) => new URL(url, baseUrl).href)
}

export function summarizeModelCache({
  model,
  cacheName = TRANSFORMERS_CACHE_NAME,
  cacheAvailable = true,
  cachedUrls = [],
  runtimeUrls = [],
  baseUrl = 'http://localhost/',
}) {
  const expectedModelUrls = getModelCacheUrls(model)
  const expectedRuntimeUrls = normalizeUrls(runtimeUrls, baseUrl)
  const cached = new Set(cachedUrls)
  const files = expectedModelUrls.map((url) => ({ url, cached: cached.has(url) }))
  const runtimeFiles = expectedRuntimeUrls.map((url) => ({ url, cached: cached.has(url) }))
  const modelCached = files.length > 0 && files.every((file) => file.cached)
  const runtimeCached = runtimeFiles.length > 0 && runtimeFiles.every((file) => file.cached)

  return {
    model,
    modelId: MODEL_REPOSITORIES[model],
    cacheName,
    cacheAvailable,
    cached: cacheAvailable && modelCached && runtimeCached,
    modelCached: cacheAvailable && modelCached,
    runtimeCached: cacheAvailable && runtimeCached,
    files,
    runtimeFiles,
    cachedFileCount: files.filter((file) => file.cached).length,
    totalFileCount: files.length,
    cachedRuntimeFileCount: runtimeFiles.filter((file) => file.cached).length,
    totalRuntimeFileCount: runtimeFiles.length,
  }
}

export async function inspectModelCache({
  model,
  cacheName = TRANSFORMERS_CACHE_NAME,
  cacheStorage = globalThis.caches,
  runtimeUrls = [],
  baseUrl = globalThis.location?.href ?? 'http://localhost/',
  enabled = true,
}) {
  const available =
    enabled &&
    typeof cacheStorage?.keys === 'function' &&
    typeof cacheStorage?.open === 'function'
  if (!available) {
    return summarizeModelCache({ model, cacheName, cacheAvailable: false, runtimeUrls, baseUrl })
  }

  const cacheNames = await cacheStorage.keys()
  if (!cacheNames.includes(cacheName)) {
    return summarizeModelCache({ model, cacheName, runtimeUrls, baseUrl })
  }

  const cache = await cacheStorage.open(cacheName)
  const cachedUrls = (await cache.keys()).map((request) =>
    typeof request === 'string' ? request : request.url,
  )
  return summarizeModelCache({ model, cacheName, cachedUrls, runtimeUrls, baseUrl })
}

export async function deleteModelCacheEntries({
  model,
  cacheName = TRANSFORMERS_CACHE_NAME,
  cacheStorage = globalThis.caches,
  runtimeUrls = [],
  baseUrl = globalThis.location?.href ?? 'http://localhost/',
  includeRuntime = false,
}) {
  if (
    typeof cacheStorage?.keys !== 'function' ||
    typeof cacheStorage?.open !== 'function'
  ) {
    throw new Error('Persistent model cache is unavailable in this browser.')
  }

  const cacheNames = await cacheStorage.keys()
  if (!cacheNames.includes(cacheName)) return { filesDeleted: 0, runtimeFilesDeleted: 0 }

  const cache = await cacheStorage.open(cacheName)
  const cachedUrls = new Set(
    (await cache.keys()).map((request) =>
      typeof request === 'string' ? request : request.url,
    ),
  )
  const modelUrls = getModelCacheUrls(model).filter((url) => cachedUrls.has(url))
  const normalizedRuntimeUrls = includeRuntime
    ? normalizeUrls(runtimeUrls, baseUrl).filter((url) => cachedUrls.has(url))
    : []

  const [modelResults, runtimeResults] = await Promise.all([
    Promise.all(modelUrls.map((url) => cache.delete(url))),
    Promise.all(normalizedRuntimeUrls.map((url) => cache.delete(url))),
  ])
  return {
    filesDeleted: modelResults.filter(Boolean).length,
    runtimeFilesDeleted: runtimeResults.filter(Boolean).length,
  }
}

export function offlineModelMessage(status) {
  if (!status.cacheAvailable) {
    return 'This browser cannot access persistent model storage. Connect to the internet to use transcription.'
  }
  if (!status.modelCached) {
    return 'This model is not cached. An internet connection is needed for its first download.'
  }
  if (!status.runtimeCached) {
    return 'The model is cached, but ONNX Runtime files are missing. Connect to the internet to download them.'
  }
  return null
}
