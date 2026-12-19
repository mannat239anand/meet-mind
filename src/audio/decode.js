const TARGET_RATE = 16000

// Decode any browser-supported audio into one 16 kHz mono channel, locally.
export async function decodeToMono16k(blob) {
  if (!blob || !blob.size) throw new Error('The audio file is empty.')
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) throw new Error('This browser cannot decode audio.')

  const bytes = await blob.arrayBuffer()
  const ctx = new Ctx()
  let decoded
  try {
    decoded = await ctx.decodeAudioData(bytes)
  } catch {
    throw new Error('This audio format is not supported. Try WAV, MP3, M4A or WebM.')
  } finally {
    await ctx.close()
  }

  const frames = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE))
  const offline = new OfflineAudioContext(1, frames, TARGET_RATE)
  const source = offline.createBufferSource()
  source.buffer = decoded
  source.connect(offline.destination)
  source.start()
  const rendered = await offline.startRendering()
  return { audio: rendered.getChannelData(0).slice(), duration: decoded.duration }
}