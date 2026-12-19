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
      if (active) throw new Error('A microphone recording is already active.')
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

function listen(target, eventName, listener) {
  target.addEventListener(eventName, listener)
  return () => target.removeEventListener(eventName, listener)
}

export function createRecordingSession({
  recorder,
  stream,
  releaseResources,
  onPartialText,
  BlobClass = Blob,
}) {
  let state = 'recording'
  let intent = null
  let failure = null
  let stopPromise = null
  let cancelPromise = null
  let resolveStop
  let rejectStop
  let resolveCancel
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
    removeListeners()
    return releaseResources()
  }

  function fail(error, { stopRecorder = true } = {}) {
    if (failure || state === 'stopped' || state === 'cancelled') return
    failure = new Error(recordingErrorMessage(error), { cause: error })
    state = 'failed'
    clearChunks()
    const releaseError = finishResources()

    if (stopRecorder && recorder.state !== 'inactive') {
      try {
        recorder.stop()
      } catch {
        // The failed session is already closed and its controls reject with failure.
      }
    }
    if (releaseError && !failure.cause) failure = releaseError
    rejectStop?.(failure)
    resolveCancel?.()
  }

  function finishAfterRecorderEvents() {
    if (!receivedFinalData || !receivedStop) return
    if (failure) return
    if (intent === 'cancel') {
      clearChunks()
      state = 'cancelled'
      finishResources()
      resolveCancel?.()
      return
    }
    if (intent !== 'stop') {
      fail(new Error('The recording stopped unexpectedly.'))
      return
    }

    state = 'stopped'
    const releaseError = finishResources()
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
    if (state === 'stopped' || state === 'cancelled' || state === 'failed') return
    fail(new Error('The microphone disconnected during recording.'))
  }

  removers.push(listen(recorder, 'dataavailable', handleData))
  removers.push(listen(recorder, 'stop', handleStop))
  removers.push(listen(recorder, 'error', handleRecorderError))
  for (const track of stream.getTracks()) {
    if (typeof track.addEventListener === 'function') {
      removers.push(listen(track, 'ended', handleTrackEnded))
    }
  }

  try {
    recorder.start()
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
      stopPromise = Promise.reject(failure)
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
    if (failure || state === 'stopped' || state === 'cancelled') return Promise.resolve()

    intent = 'cancel'
    state = 'cancelling'
    clearChunks()
    cancelPromise = new Promise((resolve) => {
      resolveCancel = resolve
    })
    try {
      if (recorder.state === 'inactive') {
        state = 'cancelled'
        finishResources()
        resolveCancel()
      } else {
        recorder.stop()
        const releaseError = releaseResources()
        if (releaseError) {
          fail(releaseError, { stopRecorder: false })
        }
      }
    } catch {
      state = 'cancelled'
      finishResources()
      resolveCancel()
    }
    return cancelPromise
  }

  return { pause, resume, stop, cancel }
}
