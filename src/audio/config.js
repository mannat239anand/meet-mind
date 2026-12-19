export const MODEL_REPOSITORIES = Object.freeze({
  tiny: 'Xenova/whisper-tiny',
  base: 'Xenova/whisper-base',
  small: 'Xenova/whisper-small',
})

const LANGUAGES = new Set(['auto', 'english', 'hindi'])

export function normalizeTranscriptionOptions(options = {}) {
  if (options !== null && (typeof options !== 'object' || Array.isArray(options))) {
    throw new TypeError('Transcription options must be an object.')
  }
  const { model = 'base', language = 'auto' } = options ?? {}
  if (!Object.hasOwn(MODEL_REPOSITORIES, model)) {
    throw new RangeError(`Unsupported Whisper model: ${model}`)
  }
  if (!LANGUAGES.has(language)) {
    throw new RangeError(`Unsupported transcription language: ${language}`)
  }
  return { model, language }
}
