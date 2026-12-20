export const RECORDING_MIME_PREFERENCES = Object.freeze([
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
])

export function selectRecordingMimeType(MediaRecorderClass) {
  if (typeof MediaRecorderClass?.isTypeSupported !== 'function') return undefined

  for (const mimeType of RECORDING_MIME_PREFERENCES) {
    try {
      if (MediaRecorderClass.isTypeSupported(mimeType)) return mimeType
    } catch {
      // Try the next browser-supported recording format.
    }
  }
  return undefined
}

export function recordingErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
      return 'Microphone permission was denied. Allow microphone access or choose an audio file.'
    case 'NotFoundError':
      return 'No microphone was found.'
    case 'NotReadableError':
      return 'The microphone is busy or could not be read. Close other apps using it and try again.'
    case 'SecurityError':
      return 'Microphone access requires HTTPS or localhost.'
    case 'NotSupportedError':
      return 'This browser does not support a recording audio format.'
    default:
      return error?.message || 'Recording failed. Check the microphone and try again.'
  }
}

export function isSecureMicrophoneContext({
  isSecureContext,
  protocol,
  hostname,
} = {}) {
  const host = String(hostname ?? '').toLowerCase()
  return (
    isSecureContext === true ||
    protocol === 'https:' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.localhost')
  )
}

export function createSessionGuard() {
  let active = false

  return {
    acquire() {
      if (active) throw new Error('An audio recording is already active.')
      active = true
      let released = false
      return () => {
        if (released) return
        released = true
        active = false
      }
    },
  }
}

export function transitionRecordingState(state, action) {
  if (state === 'recording' && action === 'pause') return 'paused'
  if (state === 'paused' && action === 'resume') return 'recording'
  return state
}

export function getMeetingAudioTracks(stream) {
  return (stream?.getAudioTracks?.() ?? []).filter(
    (track) => track && track.readyState !== 'ended',
  )
}

export function requireMeetingAudioTracks(stream) {
  const tracks = getMeetingAudioTracks(stream)
  if (!tracks.length) {
    throw new Error(
      'No tab audio was shared. Choose a tab and tick "Share tab audio", then try again.',
    )
  }
  return tracks
}

export function meetingCaptureErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
      return 'Screen-sharing permission was denied. Choose a tab and allow sharing its audio.'
    case 'NotFoundError':
      return 'No shareable tab was found. Choose a tab and tick "Share tab audio".'
    case 'SecurityError':
      return 'Meeting capture requires HTTPS or localhost.'
    default:
      return error?.message || 'Could not capture meeting tab audio. Try sharing a browser tab.'
  }
}

export function microphoneFallbackMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
      return 'Microphone permission was denied; recording tab audio only.'
    case 'NotFoundError':
      return 'No microphone was found; recording tab audio only.'
    case 'NotReadableError':
      return 'The microphone is busy or unreadable; recording tab audio only.'
    default:
      return `The microphone is unavailable; recording tab audio only. ${recordingErrorMessage(error)}`
  }
}

export async function createMeetingAudioMixer({
  tabStream,
  microphoneStream,
  AudioContextClass,
}) {
  if (typeof AudioContextClass !== 'function') {
    throw new Error('This browser does not support mixing tab and microphone audio.')
  }

  const context = new AudioContextClass()
  let destination
  const sources = []

  try {
    destination = context.createMediaStreamDestination()
    for (const stream of [tabStream, microphoneStream]) {
      const source = context.createMediaStreamSource(stream)
      sources.push(source)
      source.connect(destination)
    }
    if (context.state === 'suspended' && typeof context.resume === 'function') {
      await context.resume()
    }
  } catch (error) {
    let cleanupError = null
    for (const source of sources) {
      try {
        source.disconnect()
      } catch (disconnectError) {
        cleanupError ??= disconnectError
      }
    }
    const outputTrackError = stopMediaTracks(destination?.stream?.getTracks?.() ?? [])
    cleanupError ??= outputTrackError
    try {
      await context.close()
    } catch (closeError) {
      cleanupError ??= closeError
    }
    if (cleanupError) {
      throw new Error(
        `${error.message || 'Could not mix meeting audio.'} Audio cleanup also failed: ${cleanupError.message}`,
        { cause: error },
      )
    }
    throw error
  }

  let closePromise
  return {
    stream: destination.stream,
    close() {
      closePromise ??= (async () => {
        let cleanupError = null
        for (const source of sources) {
          try {
            source.disconnect()
          } catch (error) {
            cleanupError ??= error
          }
        }
        try {
          await context.close()
        } catch (error) {
          cleanupError ??= error
        }
        if (cleanupError) {
          throw new Error('Could not fully release the meeting audio mixer.', {
            cause: cleanupError,
          })
        }
      })()
      return closePromise
    },
  }
}

export async function releaseRecordingResources({
  streams = [],
  mixer,
  releaseGuard = () => {},
} = {}) {
  let firstError = null
  const tracks = new Set()
  for (const stream of streams) {
    try {
      for (const track of stream?.getTracks?.() ?? []) tracks.add(track)
    } catch (error) {
      firstError ??= new Error('Could not inspect media tracks for cleanup.', { cause: error })
    }
  }
  const trackError = stopMediaTracks(tracks)
  firstError ??= trackError
  try {
    await mixer?.close?.()
  } catch (error) {
    firstError ??= error instanceof Error ? error : new Error(String(error))
  }
  try {
    releaseGuard()
  } catch (error) {
    firstError ??= new Error('The recording session could not be released.', { cause: error })
  }
  return firstError
}

export function stopMediaTracks(tracks = []) {
  let firstError = null
  for (const track of new Set(tracks)) {
    try {
      track.stop()
    } catch (error) {
      firstError ??= new Error('A media track could not be released.', { cause: error })
    }
  }
  return firstError
}

function listen(target, eventName, listener) {
  target.addEventListener(eventName, listener)
  return () => target.removeEventListener(eventName, listener)
}

export function createRecordingSession({
  recorder,
  stream,
  monitorTracks = [],
  releaseResources,
  onPartialText,
  statusMessage = 'Recording.',
  trackEndedBehavior = 'fail',
  trackEndedMessage = 'The microphone disconnected during recording.',
  BlobClass = Blob,
}) {
  let state = 'recording'
  let intent = null
  let failure = null
  let failureCleanup = Promise.resolve()
  let stopPromise = null
  let cancelPromise = null
  let resourcesPromise = null
  let resolveStop
  let rejectStop
  const removers = []
  const session = { onPartialText, chunks: [] }
  let receivedFinalData = false
  let receivedStop = false

  // TODO: Generate real local partial transcripts and invoke this callback in the live-captions task.

  function removeListeners() {
    for (const remove of removers.splice(0)) remove()
  }

  function clearChunks() {
    session.chunks.length = 0
  }

  function finishResources() {
    if (!resourcesPromise) {
      removeListeners()
      try {
        resourcesPromise = Promise.resolve(releaseResources()).then(
          (result) => result ?? null,
          (error) => error,
        )
      } catch (error) {
        resourcesPromise = Promise.resolve(error)
      }
    }
    return resourcesPromise
  }

  function fail(error, { stopRecorder = true } = {}) {
    if (failure || state === 'stopped' || state === 'cancelled') return
    failure = new Error(recordingErrorMessage(error), { cause: error })
    state = 'failed'
    clearChunks()
    failureCleanup = finishResources().then((releaseError) => {
      if (releaseError) {
        failure = new Error(
          `${failure.message} Cleanup also failed: ${releaseError.message}`,
          { cause: failure },
        )
      }
      rejectStop?.(failure)
    })

    if (stopRecorder && recorder.state !== 'inactive') {
      try {
        recorder.stop()
      } catch {
        return
      }
    }
  }

  async function finishAfterRecorderEvents() {
    if (state === 'stopped' || state === 'cancelled' || state === 'failed') return
    if (!receivedFinalData || !receivedStop) return
    if (failure) return
    if (intent === 'cancel') {
      clearChunks()
      state = 'cancelled'
      await finishResources()
      return
    }
    if (intent !== 'stop') {
      fail(new Error('The recording stopped unexpectedly.'))
      return
    }

    state = 'stopped'
    const releaseError = await finishResources()
    if (releaseError) {
      clearChunks()
      rejectStop?.(releaseError)
      return
    }

    const blob = new BlobClass(session.chunks, { type: recorder.mimeType || '' })
    clearChunks()
    if (!blob.size) {
      rejectStop?.(new Error('No audio was captured. Check the microphone and try again.'))
      return
    }
    resolveStop?.(blob)
  }

  function handleStop() {
    receivedStop = true
    if (intent !== 'stop' && intent !== 'cancel') {
      fail(new Error('The recording stopped unexpectedly.'))
      return
    }
    finishAfterRecorderEvents()
  }

  function handleData(event) {
    if (failure || state === 'stopped' || state === 'cancelled') return
    if (intent === 'cancel') {
      receivedFinalData = true
      finishAfterRecorderEvents()
      return
    }
    if (intent === 'stop') receivedFinalData = true
    if (event.data?.size) session.chunks.push(event.data)
    finishAfterRecorderEvents()
  }

  function handleRecorderError(event) {
    fail(event.error ?? new Error('The recorder encountered an error.'))
  }

  function handleTrackEnded() {
    if (
      state === 'stopping' ||
      state === 'stopped' ||
      state === 'cancelling' ||
      state === 'cancelled' ||
      state === 'failed'
    ) {
      return
    }
    if (trackEndedBehavior === 'stop') {
      statusMessage = 'A shared audio source ended; finalizing captured audio.'
      stop().catch(() => {})
      return
    }
    fail(new Error(trackEndedMessage))
  }

  removers.push(listen(recorder, 'dataavailable', handleData))
  removers.push(listen(recorder, 'stop', handleStop))
  removers.push(listen(recorder, 'error', handleRecorderError))
  const observedTracks = new Set([...stream.getTracks(), ...monitorTracks])
  for (const track of observedTracks) {
    if (typeof track.addEventListener === 'function') {
      removers.push(listen(track, 'ended', handleTrackEnded))
    }
  }

  try {
    recorder.start()
    if ([...observedTracks].some((track) => track.readyState === 'ended')) {
      handleTrackEnded()
    }
  } catch (error) {
    fail(error, { stopRecorder: false })
    throw new Error(recordingErrorMessage(error), { cause: error })
  }

  function pause() {
    if (transitionRecordingState(state, 'pause') === state) return
    try {
      recorder.pause()
      state = 'paused'
    } catch (error) {
      fail(error)
    }
  }

  function resume() {
    if (transitionRecordingState(state, 'resume') === state) return
    try {
      recorder.resume()
      state = 'recording'
    } catch (error) {
      fail(error)
    }
  }

  function stop() {
    if (stopPromise) return stopPromise
    if (intent === 'cancel' || state === 'cancelled') {
      return Promise.reject(new Error('This recording was cancelled.'))
    }
    if (failure) {
      stopPromise = failureCleanup.then(() => {
        throw failure
      })
      return stopPromise
    }
    if (state !== 'recording' && state !== 'paused') {
      return Promise.reject(new Error('This recording cannot be stopped in its current state.'))
    }

    intent = 'stop'
    state = 'stopping'
    stopPromise = new Promise((resolve, reject) => {
      resolveStop = resolve
      rejectStop = reject
    })
    try {
      recorder.stop()
    } catch (error) {
      fail(error, { stopRecorder: false })
    }
    return stopPromise
  }

  function cancel() {
    if (cancelPromise) return cancelPromise
    if (intent === 'stop' || stopPromise) {
      return Promise.reject(new Error('This recording is already stopping.'))
    }
    if (failure) return failureCleanup.then(() => {})
    if (state === 'stopped' || state === 'cancelled') return Promise.resolve()

    intent = 'cancel'
    state = 'cancelling'
    clearChunks()
    try {
      if (recorder.state !== 'inactive') recorder.stop()
    } catch (error) {
      cancelPromise = finishResources().then((releaseError) => {
        state = 'cancelled'
        if (releaseError) throw releaseError
        throw new Error(recordingErrorMessage(error), { cause: error })
      })
      return cancelPromise
    }
    cancelPromise = finishResources().then((releaseError) => {
      state = 'cancelled'
      if (releaseError) throw releaseError
    })
    return cancelPromise
  }

  return {
    pause,
    resume,
    stop,
    cancel,
    get state() {
      return state
    },
    get statusMessage() {
      return statusMessage
    },
  }
}
