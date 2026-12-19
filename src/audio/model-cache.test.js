import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MODEL_CACHE_FILES,
  TRANSFORMERS_CACHE_NAME,
  deleteModelCacheEntries,
  getModelCacheUrls,
  inspectModelCache,
  offlineModelMessage,
  summarizeModelCache,
} from './model-cache.js'

function fakeCacheStorage(entries = []) {
  const stored = new Set(entries)
  const cache = {
    async keys() {
      return [...stored].map((url) => ({ url }))
    },
    async delete(url) {
      return stored.delete(url)
    },
  }
  return {
    stored,
    async keys() {
      return stored.size ? [TRANSFORMERS_CACHE_NAME] : []
    },
    async open(name) {
      assert.equal(name, TRANSFORMERS_CACHE_NAME)
      return cache
    },
  }
}

test('UNIT (fakes): enumerates Base q8 model, tokenizer, and config URLs', () => {
  const urls = getModelCacheUrls('base')
  assert.equal(MODEL_CACHE_FILES.length, 7)
  assert.ok(urls.includes('https://huggingface.co/Xenova/whisper-base/resolve/main/config.json'))
  assert.ok(
    urls.includes(
      'https://huggingface.co/Xenova/whisper-base/resolve/main/onnx/encoder_model_quantized.onnx',
    ),
  )
  assert.ok(
    urls.includes(
      'https://huggingface.co/Xenova/whisper-base/resolve/main/onnx/decoder_model_merged_quantized.onnx',
    ),
  )
  assert.ok(urls.includes('https://huggingface.co/Xenova/whisper-base/resolve/main/tokenizer.json'))
  assert.ok(
    urls.includes('https://huggingface.co/Xenova/whisper-base/resolve/main/preprocessor_config.json'),
  )
  assert.throws(() => getModelCacheUrls('unknown'), RangeError)
})

test('UNIT (fakes): reports complete and partial model/runtime cache states', () => {
  const modelUrls = getModelCacheUrls('base')
  const runtimeUrls = [
    'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.0/dist/ort-wasm-simd-threaded.asyncify.mjs',
    'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.0/dist/ort-wasm-simd-threaded.asyncify.wasm',
  ]
  const complete = summarizeModelCache({
    model: 'base',
    cachedUrls: [...modelUrls, ...runtimeUrls],
    runtimeUrls,
  })
  assert.equal(complete.cached, true)
  assert.equal(complete.modelCached, true)
  assert.equal(complete.runtimeCached, true)

  const partial = summarizeModelCache({
    model: 'base',
    cachedUrls: [modelUrls[0], runtimeUrls[0]],
    runtimeUrls,
  })
  assert.equal(partial.cached, false)
  assert.equal(partial.modelCached, false)
  assert.equal(partial.runtimeCached, false)
  assert.equal(partial.cachedFileCount, 1)
  assert.equal(partial.cachedRuntimeFileCount, 1)
})

test('UNIT (fakes): offline guidance distinguishes missing model and runtime', () => {
  assert.match(
    offlineModelMessage({ cacheAvailable: false }),
    /persistent model storage/i,
  )
  assert.match(offlineModelMessage({ cacheAvailable: true, modelCached: false }), /first download/i)
  assert.match(
    offlineModelMessage({ cacheAvailable: true, modelCached: true, runtimeCached: false }),
    /ONNX Runtime files are missing/i,
  )
  assert.equal(
    offlineModelMessage({ cacheAvailable: true, modelCached: true, runtimeCached: true }),
    null,
  )
})

test('UNIT (fakes): deletes only selected model assets unless runtime deletion is requested', async () => {
  const baseUrls = getModelCacheUrls('base')
  const runtimeUrls = ['https://cdn.example/ort.mjs', 'https://cdn.example/ort.wasm']
  const otherContent = 'https://app.example/transcript'
  const cacheStorage = fakeCacheStorage([...baseUrls, ...runtimeUrls, otherContent])

  assert.deepEqual(
    await deleteModelCacheEntries({ model: 'base', cacheStorage, runtimeUrls }),
    { filesDeleted: baseUrls.length, runtimeFilesDeleted: 0 },
  )
  assert.ok(cacheStorage.stored.has(runtimeUrls[0]))
  assert.ok(cacheStorage.stored.has(otherContent))

  assert.deepEqual(
    await deleteModelCacheEntries({
      model: 'base',
      cacheStorage,
      runtimeUrls,
      includeRuntime: true,
    }),
    { filesDeleted: 0, runtimeFilesDeleted: runtimeUrls.length },
  )
  assert.ok(cacheStorage.stored.has(otherContent))
})

test('UNIT (fakes): inspecting an absent browser cache does not create one', async () => {
  const cacheStorage = fakeCacheStorage()
  const status = await inspectModelCache({
    model: 'base',
    cacheStorage,
    runtimeUrls: ['https://cdn.example/ort.mjs'],
  })
  assert.equal(status.cacheAvailable, true)
  assert.equal(status.cached, false)
  assert.equal(cacheStorage.stored.size, 0)
})
