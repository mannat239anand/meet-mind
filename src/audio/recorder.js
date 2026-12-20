import {
  createMeetingAudioMixer,
  createRecordingSession,
  createSessionGuard,
  getMeetingAudioTracks,
  isSecureMicrophoneContext,
  meetingCaptureErrorMessage,
  microphoneFallbackMessage,
  recordingErrorMessage,
  releaseRecordingResources,
  requireMeetingAudioTracks,
  selectRecordingMimeType,
  stopMediaTracks,
} from './recorder-helpers.js'

const sessionGuard = createSessionGuard()

export async function startRecording({ onPartialText, source = 'microphone' } = {}) {
  const releaseGuard = sessionGuard.acquire()
  const streams = new Set()
  let mixer = null
  let resourcesPromise = null
  const releaseResources = () => {
    resourcesPromise ??= releaseRecordingResources({
      streams: [...streams],
      mixer,
      releaseGuard,
    })
    return resourcesPromise
  }

  try {
    if (source !== 'microphone' && source !== 'meeting') {
      throw new RangeError(`Unsupported recording source: ${source}`)
    }

    const location = globalThis.location
    if (
      !isSecureMicrophoneContext({
        isSecureContext: globalThis.isSecureContext,
        protocol: location?.protocol,
        hostname: location?.hostname,
      })
    ) {
      throw new Error(
        source === 'meeting'
          ? 'Meeting capture requires HTTPS or localhost.'
          : 'Microphone access requires HTTPS or localhost.',
      )
    }

    const mediaDevices = globalThis.navigator?.mediaDevices
    const MediaRecorderClass = globalThis.MediaRecorder
    if (typeof MediaRecorderClass !== 'function') {
      throw new Error('This browser does not support audio recording.')
    }

    let recordingStream
    let monitorTracks
    let statusMessage = 'Recording from microphone.'
    let trackEndedBehavior = 'fail'

    if (source === 'meeting') {
      if (typeof mediaDevices?.getDisplayMedia !== 'function') {
        throw new Error('This browser does not support sharing a tab with audio.')
      }

      let displayStream
      try {
        displayStream = await mediaDevices.getDisplayMedia({ video: true, audio: true })
      } catch (error) {
        throw new Error(meetingCaptureErrorMessage(error), { cause: error })
      }
      streams.add(displayStream)

      const videoReleaseError = stopMediaTracks(displayStream.getVideoTracks?.() ?? [])
      if (videoReleaseError) {
        throw new Error('Could not stop the shared video track.', { cause: videoReleaseError })
      }

      const tabAudioTracks = requireMeetingAudioTracks(displayStream)
      const microphoneTracks = []
      let microphoneStream = null
      let microphoneStatus = ''

      if (typeof mediaDevices?.getUserMedia === 'function') {
        try {
          microphoneStream = await mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          })
          streams.add(microphoneStream)
        } catch (error) {
          microphoneStatus = microphoneFallbackMessage(error)
          microphoneStream = null
        }
        if (microphoneStream) {
          microphoneTracks.push(...getMeetingAudioTracks(microphoneStream))
          if (!microphoneTracks.length) {
            microphoneStatus = 'No microphone audio was available; recording tab audio only.'
            const microphoneReleaseError = stopMediaTracks(microphoneStream.getTracks())
            if (microphoneReleaseError) throw microphoneReleaseError
            microphoneStream = null
          }
        }
      } else {
        microphoneStatus = 'Microphone access is unsupported; recording tab audio only.'
      }

      if (tabAudioTracks.some((track) => track.readyState === 'ended')) {
        throw new Error(
          'Tab audio ended before recording started. Choose a tab and tick "Share tab audio".',
        )
      }

      if (microphoneStream) {
        const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext
        mixer = await createMeetingAudioMixer({
          tabStream: displayStream,
          microphoneStream,
          AudioContextClass,
        })
        recordingStream = mixer.stream
        monitorTracks = [...tabAudioTracks, ...microphoneTracks]
        statusMessage = 'Recording shared tab audio and microphone.'
      } else {
        const MediaStreamClass = globalThis.MediaStream
        if (typeof MediaStreamClass !== 'function') {
          throw new Error('This browser cannot create an audio-only recording stream.')
        }
        recordingStream = new MediaStreamClass(tabAudioTracks)
        monitorTracks = tabAudioTracks
        statusMessage = microphoneStatus
      }
      trackEndedBehavior = 'stop'
    } else {
      if (typeof mediaDevices?.getUserMedia !== 'function') {
        throw new Error('This browser does not support microphone access.')
      }
      recordingStream = await mediaDevices.getUserMedia({ audio: true })
      streams.add(recordingStream)
      monitorTracks = recordingStream.getTracks()
    }

    if (source === 'meeting') streams.add(recordingStream)
    const mimeType = selectRecordingMimeType(MediaRecorderClass)
    const recorder = mimeType
      ? new MediaRecorderClass(recordingStream, { mimeType })
      : new MediaRecorderClass(recordingStream)

    return createRecordingSession({
      recorder,
      stream: recordingStream,
      monitorTracks,
      releaseResources,
      onPartialText,
      statusMessage,
      trackEndedBehavior,
      trackEndedMessage:
        source === 'meeting'
          ? 'A shared audio source ended during recording.'
          : 'The microphone disconnected during recording.',
    })
  } catch (error) {
    const releaseError = await releaseResources()
    let message = error instanceof Error ? error.message : recordingErrorMessage(error)
    if (releaseError) {
      message += ` Cleanup also failed: ${releaseError.message}`
    }
    throw new Error(message, { cause: error })
  }
}
