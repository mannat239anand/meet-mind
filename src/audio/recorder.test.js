import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRecordingSession,
  createSessionGuard,
  isSecureMicrophoneContext,
  recordingErrorMessage,
  selectRecordingMimeType,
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

  stop() {
    this.stopped = true
  }

  end() {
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

function fakeSession({ finalChunk = '' } = {}) {
  const guard = createSessionGuard()
  const releaseGuard = guard.acquire()
  const stream = new FakeStream()
  const recorder = new FakeRecorder()
  recorder.finalChunk = finalChunk
  let released = false
  const controls = createRecordingSession({
    recorder,
    stream,
    releaseResources() {
      if (released) return null
      released = true
      for (const track of stream.getTracks()) track.stop()
      releaseGuard()
      return null
    },
    onPartialText() {
      assert.fail('Live captions must not call onPartialText yet.')
    },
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
