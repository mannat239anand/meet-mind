import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createMeetingAudioMixer,
  createRecordingSession,
  createSessionGuard,
  getMeetingAudioTracks,
  isSecureMicrophoneContext,
  microphoneFallbackMessage,
  recordingErrorMessage,
  releaseRecordingResources,
  requireMeetingAudioTracks,
  selectRecordingMimeType,
  stopMediaTracks,
  transitionRecordingState,
} from './recorder-helpers.js'

class FakeEventTarget {
  listeners = new Map()

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) ?? new Set()
    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener)
  }

  dispatch(type, properties = {}) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ type, ...properties })
    }
  }
}

class FakeTrack extends FakeEventTarget {
  stopped = false
  stopCount = 0
  readyState = 'live'
  stopError = null

  constructor(kind = 'audio') {
    super()
    this.kind = kind
  }

  stop() {
    this.stopCount += 1
    if (this.stopError) throw this.stopError
    this.stopped = true
    this.readyState = 'ended'
  }

  end() {
    this.readyState = 'ended'
    this.dispatch('ended')
  }
}

class FakeStream {
  constructor(tracks = [new FakeTrack()]) {
    this.tracks = tracks
  }

  getTracks() {
    return this.tracks
  }

  getAudioTracks() {
    return this.tracks.filter((track) => track.kind === 'audio')
  }
}

class FakeAudioSource {
  connections = []
  disconnected = false

  constructor(stream) {
    this.stream = stream
  }

  connect(destination) {
    this.connections.push(destination)
  }

  disconnect() {
    this.disconnected = true
  }
}

class FakeAudioContext {
  static latest

  state = 'suspended'
  sources = []
  closeCount = 0
  destination = { stream: new FakeStream([new FakeTrack()]) }

  constructor() {
    FakeAudioContext.latest = this
  }

  createMediaStreamDestination() {
    return this.destination
  }

  createMediaStreamSource(stream) {
    const source = new FakeAudioSource(stream)
    this.sources.push(source)
    return source
  }

  async resume() {
    this.state = 'running'
  }

  async close() {
    this.state = 'closed'
    this.closeCount += 1
  }
}

class FakeRecorder extends FakeEventTarget {
  state = 'inactive'
  mimeType = 'audio/webm;codecs=opus'
  startCount = 0
  pauseCount = 0
  resumeCount = 0
  stopCount = 0
  finalChunk = ''
  startError = null
  autoStopEvents = true

  start() {
    if (this.startError) throw this.startError
    this.startCount += 1
    this.state = 'recording'
  }

  pause() {
    this.pauseCount += 1
    this.state = 'paused'
  }

  resume() {
    this.resumeCount += 1
    this.state = 'recording'
  }

  stop() {
    if (this.state === 'inactive') throw new Error('Already inactive.')
    this.stopCount += 1
    this.state = 'inactive'
    if (!this.autoStopEvents) return
    queueMicrotask(() => {
      this.dispatch('dataavailable', { data: new Blob([this.finalChunk]) })
      this.dispatch('stop')
    })
  }

  addChunk(text) {
    this.dispatch('dataavailable', { data: new Blob([text]) })
  }

  fail(error) {
    this.state = 'inactive'
    this.dispatch('error', { error })
  }
}

function fakeSession({
  finalChunk = '',
  monitorTracks = [],
  trackEndedBehavior = 'fail',
  trackEndedMessage,
} = {}) {
  const guard = createSessionGuard()
  const releaseGuard = guard.acquire()
  const stream = new FakeStream()
  const recorder = new FakeRecorder()
  recorder.finalChunk = finalChunk
  let released = false
  const controls = createRecordingSession({
    recorder,
    stream,
    monitorTracks,
    releaseResources() {
      if (released) return null
      released = true
      for (const track of new Set([...stream.getTracks(), ...monitorTracks])) track.stop()
      releaseGuard()
      return null
    },
    onPartialText() {
      assert.fail('Live captions must not call onPartialText yet.')
    },
    trackEndedBehavior,
    trackEndedMessage,
  })
  return { controls, guard, recorder, stream }
}

test('UNIT (fakes): selects the first supported recording MIME type or browser default', () => {
  class MimeSupport {
    static isTypeSupported(type) {
      return type === 'audio/mp4'
    }
  }
  class NoMimeSupport {
    static isTypeSupported() {
      return false
    }
  }

  assert.equal(selectRecordingMimeType(MimeSupport), 'audio/mp4')
  assert.equal(selectRecordingMimeType(NoMimeSupport), undefined)
  assert.equal(selectRecordingMimeType(class {}), undefined)
})

test('UNIT (fakes): maps permission, device, security and format errors clearly', () => {
  assert.match(recordingErrorMessage({ name: 'NotAllowedError' }), /permission was denied/i)
  assert.match(recordingErrorMessage({ name: 'NotFoundError' }), /no microphone was found/i)
  assert.match(recordingErrorMessage({ name: 'NotReadableError' }), /busy or could not be read/i)
  assert.match(recordingErrorMessage({ name: 'SecurityError' }), /HTTPS or localhost/i)
  assert.match(recordingErrorMessage({ name: 'NotSupportedError' }), /recording audio format/i)
  assert.equal(
    recordingErrorMessage(new Error('This browser does not support audio recording.')),
    'This browser does not support audio recording.',
  )
})

test('UNIT (fakes): permits localhost and HTTPS but rejects insecure origins', () => {
  assert.equal(isSecureMicrophoneContext({ protocol: 'http:', hostname: 'localhost' }), true)
  assert.equal(isSecureMicrophoneContext({ protocol: 'http:', hostname: 'meetmind.localhost' }), true)
  assert.equal(isSecureMicrophoneContext({ protocol: 'https:', hostname: 'meetmind.test' }), true)
  assert.equal(isSecureMicrophoneContext({ protocol: 'http:', hostname: 'meetmind.test' }), false)
})

test('UNIT (fakes): requires shared tab audio and reports microphone-only fallback clearly', () => {
  const videoOnly = new FakeStream([new FakeTrack('video')])
  assert.deepEqual(getMeetingAudioTracks(videoOnly), [])
  assert.throws(() => requireMeetingAudioTracks(videoOnly), /choose a tab.*Share tab audio/i)
  assert.match(
    microphoneFallbackMessage({ name: 'NotAllowedError' }),
    /permission was denied.*tab audio only/i,
  )
})

test('UNIT (fakes): creates a Web Audio mix from tab and microphone streams and closes it', async () => {
  const tabStream = new FakeStream()
  const microphoneStream = new FakeStream()
  const mixer = await createMeetingAudioMixer({
    tabStream,
    microphoneStream,
    AudioContextClass: FakeAudioContext,
  })
  const context = FakeAudioContext.latest

  assert.equal(mixer.stream, context.destination.stream)
  assert.deepEqual(
    context.sources.map((source) => source.stream),
    [tabStream, microphoneStream],
  )
  assert.ok(context.sources.every((source) => source.connections[0] === context.destination))
  assert.equal(context.state, 'running')

  const releaseError = await releaseRecordingResources({
    streams: [tabStream, microphoneStream, mixer.stream],
    mixer,
  })
  assert.equal(releaseError, null)
  assert.ok(
    [...tabStream.getTracks(), ...microphoneStream.getTracks(), ...mixer.stream.getTracks()].every(
      (track) => track.stopped,
    ),
  )

  await mixer.close()
  assert.ok(context.sources.every((source) => source.disconnected))
  assert.equal(context.closeCount, 1)
})

test('UNIT (fakes): stops the destination track and closes context when mixer setup fails', async () => {
  class FailingAudioContext extends FakeAudioContext {
    createMediaStreamSource(stream) {
      if (this.sources.length) throw new Error('Second source failed.')
      return super.createMediaStreamSource(stream)
    }
  }

  await assert.rejects(
    createMeetingAudioMixer({
      tabStream: new FakeStream(),
      microphoneStream: new FakeStream(),
      AudioContextClass: FailingAudioContext,
    }),
    /Second source failed/i,
  )

  const context = FailingAudioContext.latest
  assert.equal(context.destination.stream.getTracks()[0].stopped, true)
  assert.equal(context.closeCount, 1)
  assert.equal(context.sources[0].disconnected, true)
})

test('UNIT (fakes): releases every unique track, mixer, and session guard despite a track error', async () => {
  const first = new FakeTrack()
  const failed = new FakeTrack()
  failed.stopError = new Error('device refused stop')
  const shared = new FakeStream([first, failed])
  let mixerClosed = false
  let guardReleased = false

  const releaseError = await releaseRecordingResources({
    streams: [shared, new FakeStream([first])],
    mixer: {
      async close() {
        mixerClosed = true
      },
    },
    releaseGuard() {
      guardReleased = true
    },
  })

  assert.match(releaseError.message, /media track could not be released/i)
  assert.equal(first.stopCount, 1)
  assert.equal(failed.stopCount, 1)
  assert.equal(mixerClosed, true)
  assert.equal(guardReleased, true)
  assert.equal(stopMediaTracks([]), null)
})

test('UNIT (fakes): allows only one guarded session and resets after release', () => {
  const guard = createSessionGuard()
  const release = guard.acquire()
  assert.throws(() => guard.acquire(), /already active/i)
  release()
  release()
  assert.doesNotThrow(() => guard.acquire())
})

test('UNIT (fakes): pause and resume only transition from valid recording states', () => {
  assert.equal(transitionRecordingState('recording', 'pause'), 'paused')
  assert.equal(transitionRecordingState('paused', 'resume'), 'recording')
  assert.equal(transitionRecordingState('recording', 'resume'), 'recording')
  assert.equal(transitionRecordingState('paused', 'pause'), 'paused')

  const { controls, recorder } = fakeSession()
  controls.resume()
  controls.pause()
  controls.pause()
  controls.resume()
  controls.resume()
  assert.equal(recorder.pauseCount, 1)
  assert.equal(recorder.resumeCount, 1)
})

test('UNIT (fakes): stop waits for final data and stop events and returns the recorder MIME type', async () => {
  const { controls, recorder, stream } = fakeSession({ finalChunk: 'final' })
  recorder.addChunk('first ')
  const firstStop = controls.stop()
  assert.equal(firstStop, controls.stop())
  const blob = await firstStop

  assert.equal(await blob.text(), 'first final')
  assert.equal(blob.type, 'audio/webm;codecs=opus')
  assert.equal(recorder.stopCount, 1)
  assert.ok(stream.getTracks().every((track) => track.stopped))
  assert.equal(await controls.stop(), blob)
})

test('UNIT (fakes): stop does not resolve until both final recorder events arrive', async () => {
  const { controls, recorder } = fakeSession()
  recorder.autoStopEvents = false
  const stopPromise = controls.stop()
  let settled = false
  const observed = stopPromise.then(
    () => {
      settled = true
    },
    () => {
      settled = true
    },
  )

  recorder.dispatch('stop')
  await Promise.resolve()
  assert.equal(settled, false)

  recorder.dispatch('dataavailable', { data: new Blob(['final']) })
  assert.equal(await (await stopPromise).text(), 'final')
  await observed
})

test('UNIT (fakes): an empty recording rejects and releases every track', async () => {
  const { controls, stream } = fakeSession()
  await assert.rejects(controls.stop(), /No audio was captured/i)
  assert.ok(stream.getTracks().every((track) => track.stopped))
})

test('UNIT (fakes): cancel discards chunks and a later session contains only its own audio', async () => {
  const first = fakeSession()
  first.recorder.addChunk('discard this')
  assert.equal(await first.controls.cancel(), undefined)
  assert.ok(first.stream.getTracks().every((track) => track.stopped))
  await assert.rejects(first.controls.stop(), /cancelled/i)

  const second = fakeSession()
  second.recorder.addChunk('keep this')
  const blob = await second.controls.stop()
  assert.equal(await blob.text(), 'keep this')
  assert.ok(second.stream.getTracks().every((track) => track.stopped))
})

test('UNIT (fakes): unplugged microphone fails stop and releases tracks and session guard', async () => {
  const { controls, guard, recorder, stream } = fakeSession()
  recorder.addChunk('partial audio')
  stream.getTracks()[0].end()
  await assert.rejects(controls.stop(), /microphone disconnected/i)
  assert.ok(stream.getTracks().every((track) => track.stopped))
  assert.doesNotThrow(() => guard.acquire())
})

test('UNIT (fakes): ended meeting-tab audio stops cleanly and preserves captured audio', async () => {
  const tabAudioTrack = new FakeTrack()
  const { controls, recorder, stream } = fakeSession({
    finalChunk: 'final audio',
    monitorTracks: [tabAudioTrack],
    trackEndedBehavior: 'stop',
  })
  recorder.addChunk('captured ')
  tabAudioTrack.end()

  const blob = await controls.stop()
  assert.equal(await blob.text(), 'captured final audio')
  assert.equal(recorder.stopCount, 1)
  assert.equal(controls.state, 'stopped')
  assert.ok([...stream.getTracks(), tabAudioTrack].every((track) => track.stopped))
})

test('UNIT (fakes): recorder errors fail stop instead of returning partial audio', async () => {
  const { controls, recorder, stream } = fakeSession()
  recorder.addChunk('partial audio')
  recorder.fail(new Error('Device failed.'))
  await assert.rejects(controls.stop(), /Device failed/i)
  assert.ok(stream.getTracks().every((track) => track.stopped))
})

test('UNIT (fakes): recorder start failure releases tracks and the session guard', () => {
  const guard = createSessionGuard()
  const releaseGuard = guard.acquire()
  const stream = new FakeStream()
  const recorder = new FakeRecorder()
  recorder.startError = { name: 'NotSupportedError' }
  assert.throws(
    () =>
      createRecordingSession({
        recorder,
        stream,
        releaseResources() {
          for (const track of stream.getTracks()) track.stop()
          releaseGuard()
          return null
        },
      }),
    /recording audio format/i,
  )
  assert.ok(stream.getTracks().every((track) => track.stopped))
  assert.doesNotThrow(() => guard.acquire())
})
