import {
  createRecordingSession,
  createSessionGuard,
  isSecureMicrophoneContext,
  recordingErrorMessage,
  selectRecordingMimeType,
} from './recorder-helpers.js'

const sessionGuard = createSessionGuard()

function stopTracks(stream) {
  let firstError = null
  for (const track of stream?.getTracks?.() ?? []) {
    try {
      track.stop()
    } catch (error) {
      firstError ??= new Error('A microphone track could not be released.', { cause: error })
    }
  }
  return firstError
}

export async function startRecording({ onPartialText } = {}) {
  const releaseGuard = sessionGuard.acquire()
  let stream
  let resourcesReleased = false
  const releaseResources = () => {
    if (resourcesReleased) return null
    resourcesReleased = true
    try {
      return stopTracks(stream)
    } finally {
      releaseGuard()
    }
  }

  try {
    const location = globalThis.location
    if (
      !isSecureMicrophoneContext({
        isSecureContext: globalThis.isSecureContext,
        protocol: location?.protocol,
        hostname: location?.hostname,
      })
    ) {
      throw new Error('Microphone access requires HTTPS or localhost.')
    }

    const mediaDevices = globalThis.navigator?.mediaDevices
    if (typeof mediaDevices?.getUserMedia !== 'function') {
      throw new Error('This browser does not support microphone access.')
    }
    const MediaRecorderClass = globalThis.MediaRecorder
    if (typeof MediaRecorderClass !== 'function') {
      throw new Error('This browser does not support audio recording.')
    }

    stream = await mediaDevices.getUserMedia({ audio: true })
    const mimeType = selectRecordingMimeType(MediaRecorderClass)
    const recorder = mimeType
      ? new MediaRecorderClass(stream, { mimeType })
      : new MediaRecorderClass(stream)
    return createRecordingSession({
      recorder,
      stream,
      releaseResources,
      onPartialText,
    })
  } catch (error) {
    const releaseError = releaseResources()
    const cause = releaseError ?? error
    throw new Error(recordingErrorMessage(error), { cause })
  }
}
