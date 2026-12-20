import {
  archivedPDF,
  clearMeetings,
  deleteMeeting,
  downloadPDF,
  exportMeeting,
  filename,
  listMeetings,
  saveMeeting,
} from './index.js'
import { dashboard, editTask, filterMeetings, localDay, meetingRecord } from './meetings.js'

function friendlyError(err) {
  if (err?.name === 'QuotaExceededError')
    return 'Storage full. Export your work and free space before saving.'
  if (err?.name === 'NotAllowedError')
    return 'Microphone access denied. Choose a local file instead.'
  if (err?.name === 'SecurityError') return 'Browser storage is blocked for this site.'
  return err?.message || 'Action failed. Please try again.'
}

// Only one asynchronous operation owns the open meeting at a time.
// Other members can supply their implementations without importing the React UI.
export function createWorkspace({
  startRecording,
  transcribeAudio,
  prepareModel,
  getModelStatus,
  analyzeMeeting,
  calculateScore,
}) {
  let snapshot
  let recorder
  let draft
  const listeners = new Set()
  function publish(changes) {
    snapshot = { ...snapshot, ...changes }
    if ('history' in changes || 'today' in changes) {
      snapshot.dashboard = dashboard(snapshot.history, snapshot.today)
    }
    for (const notify of listeners) notify()
  }
  function requireIdle() {
    if (snapshot.busy) throw new Error('Wait for the current operation to finish.')
    if (recorder) throw new Error('Stop or cancel the recording first.')
  }

  async function run(fn) {
    requireIdle()
    publish({ busy: true })
    try {
      return await fn()
    } catch (err) {
      publish({ message: friendlyError(err) })
      throw err
    } finally {
      publish({ busy: false })
    }
  }

  function current() {
    if (!snapshot.meeting) throw new Error('Open a meeting first.')
    return snapshot.meeting
  }
  function find(id) {
    const m = snapshot.history.find((row) => row.id === id)
    if (!m) throw new Error('Meeting not found.')
    return m
  }
  const closed = { meeting: null, audio: null, dirty: false }
  function retainDraft(meeting, audio, mode, error = '', cloudConsent = false) {
    draft = { meeting, audio, mode, error, cloudConsent }
    publish({ analysisDraft: { meeting, error, mode } })
  }
  async function finishAnalysis(input, audio, mode, cloudConsent = false) {
    const analysis = await analyzeMeeting(input, { mode, cloudConsent })
    const meeting = meetingRecord({ ...input, ...analysis })
    draft = null
    publish({ meeting, audio, dirty: true, analysisDraft: null, message: meeting.analysisState === 'partial' ? 'Analysis ready with review notices. Check flagged items before saving.' : 'Review the results before saving.' })
    return meeting
  }
  const actions = {
    checkModel: () =>
      run(async () => {
        const modelStatus = await getModelStatus('base')
        publish({ modelStatus })
        return modelStatus
      }),
    prepareOffline: () =>
      run(async () => {
        publish({ message: 'Preparing transcription for offline use…' })
        const modelStatus = await prepareModel('base', (message) => publish({ message }))
        publish({
          modelStatus,
          message: modelStatus.cached
            ? 'Transcription model ready for offline use.'
            : 'Offline preparation is incomplete. Reconnect and try again.',
        })
        return modelStatus
      }),
    startRecording: (options = {}) =>
      run(async () => {
        // A late caption from a cancelled session must never appear in a new one.
        let controls
        const source = await startRecording({
          source: options.source ?? 'microphone',
          onPartialText(text) {
            if (controls && recorder === controls && typeof text === 'string') {
              publish({ liveText: text })
            }
          },
        })
        function checkSession() {
          if (recorder !== controls) throw new Error('This recording has ended.')
        }
        async function finish(method) {
          checkSession()
          recorder = null
          publish({ busy: true, recording: false, liveText: '' })
          try {
            const result = await source[method]()
            publish({ message: method === 'stop' ? 'Recording stopped.' : 'Recording discarded.' })
            if (method === 'stop') return result
          } catch (err) {
            publish({ message: friendlyError(err) })
            throw err
          } finally {
            publish({ busy: false })
          }
        }
        controls = {
          pause() {
            checkSession()
            return source.pause()
          },
          resume() {
            checkSession()
            return source.resume()
          },
          stop: () => finish('stop'),
          cancel: () => finish('cancel'),
        }
        recorder = controls
        publish({ recording: true, liveText: '', message: 'Recording in progress.' })
        return controls
      }),
    process: (blob, details) =>
      run(async () => {
        if (details?.analysisMode === 'hosted' && details.cloudConsent !== true) throw new Error('Confirm permission to send the transcript to Groq before hosted analysis.')
        if (!blob?.size) throw new Error('Choose a non-empty recording.')
        const meta = meetingRecord({ ...details, id: crypto.randomUUID() })
        publish({ message: 'Transcribing recording…' })
        const result = await transcribeAudio(blob, (message) => publish({ message }))
        if (!result.transcript?.trim())
          throw new Error('No speech detected. Try a clearer recording.')
        // Forward text and timestamps only. A recorder may return extra fields.
        const { transcript, segments, duration, language } = result
        const input = meetingRecord({ ...meta, transcript, segments, duration, language })
        publish({ message: 'Analyzing meeting…' })
        const mode = ['ollama', 'hosted'].includes(details.analysisMode) ? details.analysisMode : 'local'
        const cloudConsent = details.cloudConsent === true
        publish({ message: mode === 'hosted' ? 'Generating meeting minutes with the hosted provider…' : mode === 'ollama' ? 'Ollama is generating meeting minutes locally…' : 'Analyzing with local rules…' })
        retainDraft(input, blob, mode, '', cloudConsent)
        try {
          return await finishAnalysis(input, blob, mode, cloudConsent)
        } catch (err) {
          retainDraft(input, blob, mode, friendlyError(err), cloudConsent)
          throw err
        }
      }),
    retryAnalysis: (options = {}) =>
      run(async () => {
        if (!draft) throw new Error('There is no transcribed draft to retry.')
        const pending = draft
        if (pending.mode === 'hosted' && options.cloudConsent !== true) throw new Error('Confirm permission before retrying hosted analysis.')
        if (snapshot.dirty && snapshot.meeting && snapshot.meeting.id !== pending.meeting.id) throw new Error('Save or close the current meeting before retrying the retained transcript.')
        publish({ message: 'Retrying analysis using the retained transcript…' })
        try {
          return await finishAnalysis(pending.meeting, pending.audio, pending.mode, options.cloudConsent === true)
        } catch (err) {
          retainDraft(pending.meeting, pending.audio, pending.mode, friendlyError(err), pending.cloudConsent)
          throw err
        }
      }),
    discardAnalysisDraft() {
      requireIdle()
      draft = null
      publish({ analysisDraft: null, message: 'Retained transcript discarded.' })
    },
    openTranscriptDraft() {
      requireIdle()
      if (!draft) throw new Error('There is no transcribed draft to open.')
      if (snapshot.dirty && snapshot.meeting) throw new Error('Save or close the current meeting before opening the retained transcript.')
      const pending = draft
      const meeting = meetingRecord({
        ...pending.meeting, analysisMode: ['ollama', 'hosted'].includes(pending.mode) ? pending.mode : 'local',
        analysisState: 'failed',
        summary: 'Analysis is unavailable. The transcript is retained for review and can be saved or reanalysed.',
        analysisWarnings: [pending.error || 'Analysis has not completed.'],
      })
      draft = null
      publish({ meeting, audio: pending.audio, dirty: true, analysisDraft: null, message: 'Transcript opened. Save it or retry analysis.' })
      return meeting
    },
    reanalyze: (mode = 'ollama', options = {}) =>
      run(async () => {
        if (mode === 'hosted' && options.cloudConsent !== true) throw new Error('Confirm permission before hosted reanalysis.')
        const existing = current()
        const input = meetingRecord({ ...existing, analysisMode: 'local', analysisModel: null, analysisProvider: null, summary: '', tasks: [], decisions: [], questions: [], analysisState: 'complete', analysisWarnings: [], analysisSuggestions: [] })
        publish({ message: mode === 'hosted' ? 'Generating minutes with the hosted provider…' : 'Ollama is generating meeting minutes locally…' })
        const analysis = await analyzeMeeting(input, { mode, cloudConsent: options.cloudConsent === true })
        const meeting = meetingRecord({ ...input, ...analysis })
        publish({ meeting, dirty: true, message: 'New analysis ready. Review before saving.' })
        return meeting
      }),
    replaceMeeting(changes) {
      requireIdle()
      const previous = current()
      const changedSegments = new Set(changes.segments.filter(segment =>
        previous.segments.find(old => old.id === segment.id)?.text !== segment.text
      ).map(segment => String(segment.id)))
      const clearQuote = row => changedSegments.has(String(row.segmentId))
        ? { ...row, evidenceQuote: undefined }
        : row
      const meeting = meetingRecord({
        ...changes, id: previous.id,
        tasks: changes.tasks.map(clearQuote),
        decisions: changes.decisions.map(clearQuote),
        questions: changes.questions.map(clearQuote),
      })
      meeting.accountabilityScore = calculateScore(meeting.tasks.filter(t => t.review !== 'rejected' && (t.evidenceStatus !== 'unverified' || t.review === 'confirmed')))
      publish({ meeting, dirty: true, message: 'Meeting edits ready to save.' })
      return meeting
    },
    editTask(id, patch) {
      requireIdle()
      try {
        const meeting = editTask(current(), id, patch, calculateScore)
        publish({ meeting, dirty: true, message: 'Unsaved changes.' })
      } catch (err) {
        publish({ message: friendlyError(err) })
        throw err
      }
    },
    linkDecision(index, previous) {
      requireIdle()
      const meeting = current()
      if (!meeting.decisions[index]) throw new Error('Choose a decision in the open meeting.')
      let replaces
      if (previous) {
        const older = find(previous.meetingId)
        if (
          older.id === meeting.id ||
          older.date > meeting.date ||
          !older.decisions.some((d) => d.segmentId === previous.segmentId && d.segmentId != null)
        )
          throw new Error('Choose a decision from an earlier meeting.')
        replaces = { meetingId: older.id, segmentId: previous.segmentId }
      }
      const decisions = meeting.decisions.map((d, i) => (i === index ? { ...d, replaces } : d))
      publish({
        meeting: { ...meeting, decisions },
        dirty: true,
        message: 'Unsaved decision changes.',
      })
    },
    save: () =>
      run(async () => {
        publish({ message: 'Preparing local minutes…' })
        const meeting = await saveMeeting(current())
        publish({
          meeting,
          history: await listMeetings(),
          dirty: false,
          message: 'Meeting and PDF saved on this device.',
        })
        return meeting
      }),
    refresh: () =>
      run(async () => {
        publish({ history: await listMeetings() })
      }),
    open: (id) =>
      run(() => {
        const meeting = find(id)
        publish({ ...closed, meeting, message: 'Saved meeting. Original audio was not retained.' })
        return meeting
      }),
    remove: (id) =>
      run(async () => {
        await deleteMeeting(id)
        publish({
          ...(snapshot.meeting?.id === id ? closed : {}),
          history: await listMeetings(),
          message: 'Meeting and PDF deleted.',
        })
      }),
    clearAll: (confirmation) =>
      run(async () => {
        if (confirmation !== 'DELETE ALL')
          throw new Error('Confirm deletion of all meetings first.')
        await clearMeetings()
        draft = null
        publish({ ...closed, analysisDraft: null, history: [], message: 'All local meetings and PDFs deleted.' })
      }),
    clear() {
      if (snapshot.busy) return
      const finish = recorder?.cancel()
      const keepDraft = draft && snapshot.meeting && draft.meeting.id !== snapshot.meeting.id
      if (!keepDraft) draft = null
      publish({ ...closed, ...(!keepDraft ? { analysisDraft: null } : {}), message: 'Ready for a meeting.' })
      return finish
    },
    search: (filters) => filterMeetings(snapshot.history, filters),
    exportPDF: (options) =>
      run(async () => {
        const pdf = await exportMeeting(current(), options)
        publish({ message: 'PDF prepared for download.' })
        return pdf
      }),
    archivedPDF,
    openArchive: (id) =>
      run(async () => {
        // Open the tab during the user's click, before the IndexedDB read.
        const tab = window.open('about:blank', '_blank')
        if (!tab) throw new Error('Allow pop-ups for MeetMind or download the PDF instead.')
        tab.opener = null
        try {
          const url = URL.createObjectURL(await archivedPDF(id))
          tab.location.replace(url)
          setTimeout(() => URL.revokeObjectURL(url), 60000)
        } catch (err) {
          tab.close()
          throw err
        }
      }),
    downloadArchive: (id) =>
      run(async () => {
        const m = find(id)
        downloadPDF(await archivedPDF(id), filename(m))
        publish({ message: 'Archived PDF prepared for download.' })
      }),
  }

  snapshot = {
    ...actions,
    ...closed,
    analysisDraft: null,
    history: [],
    busy: false,
    recording: false,
    liveText: '',
    today: localDay(),
    dashboard: dashboard([]),
    online: globalThis.navigator?.onLine ?? true,
    shellCached: false,
    modelStatus: null,
    message: 'Ready for a meeting.',
  }
  let loading
  return {
    getSnapshot: () => snapshot,
    subscribe(notify) {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    initialize() {
      // React StrictMode can mount twice. Read history once per workspace.
      loading ??= actions.refresh().then(async () => {
        if (typeof getModelStatus === 'function') await actions.checkModel()
      }).catch(() => {
        loading = undefined
      })
      return loading
    },
    updateDay() {
      if (snapshot.today !== localDay()) publish({ today: localDay() })
    },
    setOnline: (online) => publish({ online }),
    setShellCached: (shellCached) => publish({ shellCached }),
  }
}
