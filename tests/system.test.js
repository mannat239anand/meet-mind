import 'fake-indexeddb/auto'
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import pdfMake from 'pdfmake/build/pdfmake.js'
import {
  archivedPDF,
  clearMeetings,
  deleteMeeting,
  filename,
  listMeetings,
  saveMeeting,
} from '../src/system/index.js'
import { createWorkspace } from '../src/system/controller.js'
import { dashboard, editTask, meetingRecord } from '../src/system/meetings.js'

const details = { title: 'Agenda', participants: ['Ada'], date: '2026-12-14' }
const evidence = { segmentId: 1, timestamp: 0 }
const transcript = {
  segments: [{ id: 1, start: 0, end: 12, text: 'A fictional statement.' }],
  duration: 12,
  language: 'en',
  transcript: 'A fictional statement.',
}
const report = {
  summary: 'Test summary',
  questions: [],
  decisions: [{ text: 'A decision', ...evidence }],
  tasks: [{ id: 't1', description: 'Review minutes', deadline: '2026-12-18', ...evidence }],
  accountabilityScore: 50,
}
const sample = { id: 'm1', ...details, ...transcript, ...report }
const dependencies = {
  startRecording: async () => {
    throw new DOMException('Blocked', 'NotAllowedError')
  },
  transcribeAudio: async (_, progress) => {
    progress('Working')
    return transcript
  },
  analyzeMeeting: () => report,
  calculateScore: (tasks) => (tasks.length ? (tasks[0].owner ? 100 : 50) : null),
}

beforeEach(clearMeetings)

test('save, replace and delete notes and PDF together without retaining audio', async () => {
  const audio = new Blob(['fictional audio'])
  await saveMeeting({ ...sample, audio, segments: [{ ...sample.segments[0], audio }] })
  const [row] = await listMeetings()
  assert.ok(!('audio' in row))
  assert.ok(!('audio' in row.segments[0]))
  const pdf = await archivedPDF(sample.id)
  assert.equal(pdf.type, 'application/pdf')
  assert.equal(await pdf.slice(0, 5).text(), '%PDF-')
  await saveMeeting({ ...sample, title: 'Edited' })
  const history = await listMeetings()
  assert.equal(history.length, 1)
  assert.equal(history[0].title, 'Edited')
  assert.notDeepEqual(await (await archivedPDF(sample.id)).arrayBuffer(), await pdf.arrayBuffer())
  await deleteMeeting(sample.id)
  assert.deepEqual(await listMeetings(), [])
  await assert.rejects(archivedPDF(sample.id), /No saved PDF/)
})

test('PDF minutes show open questions or a dedicated empty message', async (t) => {
  const createPdf = t.mock.method(pdfMake, 'createPdf')
  function sectionBody(title) {
    const { content } = createPdf.mock.calls.at(-1).arguments[0]
    const heading = content.findIndex((item) => item.text === title)
    assert.ok(heading >= 0, `Missing PDF section: ${title}`)
    return content[heading + 1]
  }

  await saveMeeting({ ...sample, decisions: [], questions: [] })
  assert.equal(sectionBody('Decisions').text, 'None recorded')
  assert.equal(sectionBody('Open questions').text, 'No unanswered questions found')

  const question = { ...evidence, text: 'Who will review the minutes?' }
  await saveMeeting({ ...sample, questions: [question] })
  const { stack } = sectionBody('Open questions')
  assert.equal(stack.length, 1)
  assert.equal(stack[0].columns[0].text, '00:00')
  assert.equal(stack[0].columns[1].text[0].text, question.text)
})

test('dates, search, stable IDs and invalid updates', async () => {
  await saveMeeting(sample)
  await saveMeeting({ ...sample, id: 2, title: 'Plan', date: '2026-12-18' })
  assert.deepEqual(
    (await listMeetings()).map((m) => m.id),
    [2, 'm1'],
  )
  assert.equal(
    (await listMeetings({ query: 'GEN', from: details.date, to: details.date }))[0].id,
    'm1',
  )
  await assert.rejects(saveMeeting({ ...sample, date: '2026-02-30' }), /calendar date/)
  assert.equal((await listMeetings()).length, 2)
  assert.equal(filename({ ...sample, title: '../../unsafe?' }), '2026-12-14-unsafe.pdf')
  await clearMeetings()
  await assert.rejects(archivedPDF(2))
})

test('task edits keep source IDs and distinguish due today, overdue and rejected', () => {
  const m = meetingRecord(sample)
  assert.equal(dashboard([m], '2026-12-18').reminders.length, 1)
  assert.equal(dashboard([m], '2026-12-18').totals.overdue, 0)
  assert.equal(dashboard([m], '2026-12-19').totals.overdue, 1)
  const changed = editTask(
    m,
    't1',
    { owner: 'Ada', id: 99, timestamp: 17, status: 'done', review: 'confirmed' },
    dependencies.calculateScore,
  )
  assert.equal(changed.tasks[0].timestamp, 0)
  assert.equal(changed.tasks[0].id, 't1')
  assert.equal(changed.accountabilityScore, 100)
  assert.equal(dashboard([changed]).totals.completed, 1)
  const removed = editTask(m, 't1', { review: 'rejected' }, dependencies.calculateScore)
  assert.equal(removed.accountabilityScore, null)
  assert.equal(dashboard([removed]).totals.tasks, 0)
  assert.equal(m.tasks[0].owner, null)
})

test('explicit decision changes reference the older meeting', () => {
  const updated = meetingRecord({
    ...sample,
    id: 'm2',
    decisions: [{ ...evidence, text: 'New decision', replaces: { meetingId: 'm1', segmentId: 1 } }],
  })
  assert.equal(dashboard([sample, updated]).changes[0].previous.text, 'A decision')
  assert.equal(dashboard([updated]).changes[0].previous, null)
})

test('controller processes, edits, archives and reopens without a retained audio file', async () => {
  const workspace = createWorkspace(dependencies)
  const app = workspace.getSnapshot
  const audio = new Blob(['synthetic'])
  await workspace.initialize()
  await app().process(audio, details)
  assert.equal(app().audio, audio)
  const id = app().meeting.id
  app().editTask('t1', { owner: 'Ada' })
  await app().save()
  assert.equal(app().dirty, false)
  assert.equal(app().dashboard.totals.seconds, 12)
  app().clear()
  await app().open(id)
  assert.equal(app().meeting.tasks[0].owner, 'Ada')
  assert.equal(app().audio, null)
  await assert.rejects(app().clearAll(''), /Confirm/)
  await app().remove(id)
  assert.equal(app().meeting, null)
  assert.equal(app().history.length, 0)
})

test('failures and double clicks release busy state and preserve the open meeting', async () => {
  const app = createWorkspace(dependencies).getSnapshot
  await assert.rejects(app().startRecording())
  assert.match(app().message, /denied/)
  const first = app().process(new Blob(['clip']), details)
  await assert.rejects(app().process(new Blob(['clip']), details), /Wait/)
  await first
  const current = app().meeting
  await assert.rejects(app().process(new Blob([]), details))
  assert.equal(app().busy, false)
  assert.equal(app().meeting, current)
})

test('an explicit replacement is persisted and a removed prior decision is handled', async () => {
  const app = createWorkspace(dependencies).getSnapshot
  await saveMeeting(sample)
  await app().refresh()
  await app().process(new Blob(['clip']), { ...details, date: '2026-12-15' })
  app().linkDecision(0, { meetingId: 'm1', segmentId: 1 })
  await app().save()
  assert.equal(app().dashboard.changes[0].previous.meetingId, 'm1')
  await app().remove('m1')
  assert.equal(app().dashboard.changes[0].previous, null)
  await app().clearAll('DELETE ALL')
  assert.deepEqual(app().history, [])
})

test('invalid or failed analysis never replaces an existing meeting or persists raw speech', async () => {
  const app = createWorkspace({
    ...dependencies,
    analyzeMeeting: () => {
      throw new Error('Analysis not connected')
    },
  }).getSnapshot
  await saveMeeting(sample)
  await app().refresh()
  await app().open(sample.id)
  await assert.rejects(app().process(new Blob(['clip']), details), /Analysis not connected/)
  assert.equal(app().meeting.id, sample.id)
  assert.equal(app().busy, false)
  assert.equal(app().audio, null)
  assert.equal((await listMeetings()).length, 1)
})

test('storage exhaustion rolls back both the edited meeting and its PDF', async () => {
  await saveMeeting(sample)
  const initial = await archivedPDF(sample.id)
  const original = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (value, key) {
    const request = original.call(this, value, key)
    if (String(key).startsWith('pdf:')) this.transaction.abort()
    return request
  }
  try {
    await assert.rejects(saveMeeting({ ...sample, title: 'Unsaved title' }))
  } finally {
    IDBObjectStore.prototype.put = original
  }
  assert.equal((await listMeetings())[0].title, sample.title)
  assert.deepEqual(await (await archivedPDF(sample.id)).arrayBuffer(), await initial.arrayBuffer())
})

test('live captions are temporary and late events cannot overwrite a new session', async () => {
  const captions = []
  const calls = []
  const blob = new Blob(['fixture'])
  const { getSnapshot: app } = createWorkspace({
    ...dependencies,
    async startRecording({ onPartialText }) {
      captions.push(onPartialText)
      return {
        pause() {
          calls.push('pause')
        },
        resume() {
          calls.push('resume')
        },
        stop() {
          calls.push('stop')
          return blob
        },
        cancel() {
          calls.push('cancel')
        },
      }
    },
  })
  const first = await app().startRecording()
  assert.equal(app().recording, true)
  captions[0]('Draft only')
  assert.equal(app().liveText, 'Draft only')
  await assert.rejects(app().startRecording(), /cancel/)
  await assert.rejects(app().process(blob, details), /cancel/)
  first.pause()
  first.resume()
  assert.equal(await first.stop(), blob)
  assert.equal(app().liveText, '')
  const second = await app().startRecording()
  captions[1]('Second draft')
  captions[0]('Too late')
  assert.equal(app().liveText, 'Second draft')
  await app().clear()
  await assert.rejects(second.stop(), /ended/)
  captions[1]('Also too late')
  assert.equal(app().liveText, '')
  assert.equal(app().recording, false)
  assert.deepEqual(calls, ['pause', 'resume', 'stop', 'cancel'])
  assert.deepEqual(await listMeetings(), [])
})

test('a failed stop releases the workspace and clears provisional text', async () => {
  let send
  const { getSnapshot: app } = createWorkspace({
    ...dependencies,
    async startRecording({ onPartialText }) {
      send = onPartialText
      return {
        async stop() {
          throw new Error('Microphone disconnected')
        },
      }
    },
  })
  const controls = await app().startRecording()
  send('Draft')
  await assert.rejects(controls.stop(), /disconnected/)
  assert.equal(app().message, 'Microphone disconnected')
  assert.equal(app().busy, false)
  assert.equal(app().recording, false)
  assert.equal(app().liveText, '')
  await app().process(new Blob(['fixture']), details)
  assert.equal(app().meeting.transcript, transcript.transcript)
})

test('offline preparation publishes readiness, preserves the meeting and recovers after failure', async () => {
  let fail = true
  const controller = createWorkspace({
    ...dependencies,
    getModelStatus: async () => ({ cached: false }),
    prepareModel: async (_model, progress) => {
      progress('Downloading model')
      if (fail) throw new Error('Download interrupted')
      return { cached: true }
    },
  })
  await controller.initialize()
  assert.equal(controller.getSnapshot().modelStatus.cached, false)
  await controller.getSnapshot().process(new Blob(['fictional']), details)
  const id = controller.getSnapshot().meeting.id
  await assert.rejects(controller.getSnapshot().prepareOffline(), /Download interrupted/)
  assert.equal(controller.getSnapshot().busy, false)
  assert.equal(controller.getSnapshot().meeting.id, id)
  fail = false
  await controller.getSnapshot().prepareOffline()
  assert.equal(controller.getSnapshot().modelStatus.cached, true)
  assert.equal(controller.getSnapshot().meeting.id, id)
  assert.equal(controller.getSnapshot().busy, false)
})

test('Ollama reanalysis preserves the recording and previous results on failure', async () => {
  let shouldFail = false
  const modes = []
  const controller = createWorkspace({
    ...dependencies,
    analyzeMeeting: (_meeting, options) => {
      modes.push(options?.mode)
      if (shouldFail) throw new Error('Ollama unavailable')
      return { ...report, analysisMode: options?.mode === 'ollama' ? 'ollama' : 'local', analysisModel: options?.mode === 'ollama' ? 'test:4b' : null }
    },
  })
  await controller.initialize()
  const blob = new Blob(['fictional'])
  await controller.getSnapshot().process(blob, { ...details, analysisMode: 'ollama' })
  assert.equal(controller.getSnapshot().meeting.analysisMode, 'ollama')
  const original = controller.getSnapshot().meeting
  shouldFail = true
  await assert.rejects(controller.getSnapshot().reanalyze('ollama'), /Ollama unavailable/)
  assert.equal(controller.getSnapshot().meeting, original)
  assert.equal(controller.getSnapshot().audio, blob)
  assert.equal(controller.getSnapshot().busy, false)
  shouldFail = false
  await controller.getSnapshot().reanalyze('ollama')
  assert.equal(controller.getSnapshot().meeting.id, original.id)
  assert.equal(controller.getSnapshot().audio, blob)
  assert.deepEqual(modes, ['ollama', 'ollama', 'ollama'])
})

test('deadline review notes survive saving and clear only after a manual date edit', async () => {
  const note = 'Check the supporting transcript and enter the date manually.'
  const flagged = { ...sample, summary: 'A fictional summary.\n\nSome deadlines need review.', tasks: [{ ...sample.tasks[0], deadline: null, deadlineNote: note }] }
  await saveMeeting(flagged)
  let [saved] = await listMeetings()
  assert.equal(saved.tasks[0].deadlineNote, note)
  const ownerEdit = editTask(saved, 't1', { owner: 'Ada' }, dependencies.calculateScore)
  assert.equal(ownerEdit.tasks[0].deadlineNote, note)
  const corrected = editTask(ownerEdit, 't1', { deadline: '2026-12-21' }, dependencies.calculateScore)
  assert.equal(corrected.tasks[0].deadlineNote, undefined)
  assert.equal(corrected.summary, 'A fictional summary.')
  await saveMeeting(corrected)
  const [reloaded] = await listMeetings()
  assert.equal(reloaded.tasks[0].deadline, '2026-12-21')
  assert.equal(reloaded.tasks[0].deadlineNote, undefined)
})

test('failed analysis retains normalized transcript and retry does not transcribe again', async () => {
  let transcriptions = 0
  let fail = true
  const controller = createWorkspace({
    ...dependencies,
    transcribeAudio: async () => { transcriptions++; return transcript },
    analyzeMeeting: () => { if (fail) throw new Error('Invalid model output'); return report },
  })
  await controller.initialize()
  const blob = new Blob(['fictional'])
  await assert.rejects(controller.getSnapshot().process(blob, details), /Invalid model/)
  const pending = controller.getSnapshot().analysisDraft
  assert.equal(pending.meeting.transcript, transcript.transcript)
  assert.equal(pending.error, 'Invalid model output')
  assert.ok(!('audio' in pending.meeting))
  assert.equal(controller.getSnapshot().meeting, null)
  fail = false
  await controller.getSnapshot().retryAnalysis()
  assert.equal(transcriptions, 1)
  assert.equal(controller.getSnapshot().audio, blob)
  assert.equal(controller.getSnapshot().meeting.id, pending.meeting.id)
  assert.equal(controller.getSnapshot().analysisDraft, null)
})
test('a failed model call can be saved as an explicitly unanalysed transcript', async () => {
  const controller = createWorkspace({
    ...dependencies,
    analyzeMeeting: () => { throw new Error('Ollama unavailable') },
  })
  await controller.initialize()
  await assert.rejects(controller.getSnapshot().process(new Blob(['fictional']), { ...details, analysisMode: 'ollama' }))
  controller.getSnapshot().openTranscriptDraft()
  assert.equal(controller.getSnapshot().meeting.analysisState, 'failed')
  assert.equal(controller.getSnapshot().meeting.transcript, transcript.transcript)
  await controller.getSnapshot().save()
  const [saved] = await listMeetings()
  assert.equal(saved.analysisState, 'failed')
  assert.equal(saved.transcript, transcript.transcript)
  assert.deepEqual(saved.tasks, [])
  assert.ok(saved.analysisWarnings.length)
  assert.ok(!('audio' in saved))
})
test('failed replacement retains its draft when an unrelated open meeting closes', async () => {
  let fail = false
  const controller = createWorkspace({
    ...dependencies,
    analyzeMeeting: () => { if (fail) throw new Error('Bad response'); return report },
  })
  await controller.initialize()
  await controller.getSnapshot().process(new Blob(['one']), details)
  await controller.getSnapshot().save()
  const previous = controller.getSnapshot().meeting
  fail = true
  await assert.rejects(controller.getSnapshot().process(new Blob(['two']), { ...details, title: 'Second' }))
  assert.equal(controller.getSnapshot().meeting, previous)
  const pending = controller.getSnapshot().analysisDraft
  await controller.getSnapshot().open(previous.id)
  assert.equal(controller.getSnapshot().analysisDraft, pending)
  controller.getSnapshot().clear()
  assert.equal(controller.getSnapshot().analysisDraft, pending)
  controller.getSnapshot().discardAnalysisDraft()
  assert.equal(controller.getSnapshot().analysisDraft, null)
  await assert.rejects(controller.getSnapshot().retryAnalysis(), /no transcribed draft/)
})
test('unverified task candidates survive saving but stay out of scores and dashboard until confirmed', async () => {
  const candidate = { ...report.tasks[0], id: 'candidate', owner: 'Ada', deadline: '2026-12-18', evidenceStatus: 'unverified', sourceNote: 'Verify this suggestion.', timestamp: null, segmentId: null }
  const m = meetingRecord({
    ...sample, analysisState: 'partial',
    analysisWarnings: ['One source needs review.'],
    analysisSuggestions: [{ kind: 'decision', text: 'Unverified decision', reason: 'No quote' }],
    tasks: [...sample.tasks, candidate],
  })
  const edited = editTask(m, 'candidate', { owner: 'Ada' }, dependencies.calculateScore)
  assert.equal(edited.accountabilityScore, 50)
  assert.equal(dashboard([edited], '2026-12-19').tasks.length, 1)
  await saveMeeting(edited)
  const [saved] = await listMeetings()
  assert.equal(saved.tasks[1].evidenceStatus, 'unverified')
  assert.equal(saved.tasks[1].timestamp, null)
  assert.equal(saved.analysisSuggestions.length, 1)
  const confirmed = editTask(saved, 'candidate', { review: 'confirmed' }, dependencies.calculateScore)
  assert.equal(dashboard([confirmed], '2026-12-19').tasks.length, 2)
})
test('PDF minutes omit unverified candidates until explicit confirmation', async () => {
  const original = pdfMake.createPdf
  const documents = []
  pdfMake.createPdf = (...args) => { documents.push(args[0]); return original.apply(pdfMake, args) }
  try {
    const row = { ...sample, tasks: [{ ...sample.tasks[0], description: 'Unverified candidate marker', evidenceStatus: 'unverified' }] }
    await saveMeeting(row)
    assert.ok(!JSON.stringify(documents.at(-1)).includes('Unverified candidate marker'))
    await saveMeeting({ ...row, tasks: [{ ...row.tasks[0], review: 'confirmed' }] })
    assert.ok(JSON.stringify(documents.at(-1)).includes('Unverified candidate marker'))
  } finally { pdfMake.createPdf = original }
})

test('retrying a retained draft cannot overwrite edits in another open meeting', async () => {
  let fail = false
  const controller = createWorkspace({
    ...dependencies,
    analyzeMeeting: () => { if (fail) throw new Error('Bad response'); return report },
  })
  await controller.initialize()
  await controller.getSnapshot().process(new Blob(['first']), details)
  await controller.getSnapshot().save()
  const id = controller.getSnapshot().meeting.id
  fail = true
  await assert.rejects(controller.getSnapshot().process(new Blob(['second']), { ...details, title: 'Second' }))
  controller.getSnapshot().editTask('t1', { owner: 'Ada' })
  fail = false
  await assert.rejects(controller.getSnapshot().retryAnalysis(), /Save or close/)
  assert.equal(controller.getSnapshot().meeting.id, id)
  assert.equal(controller.getSnapshot().meeting.tasks[0].owner, 'Ada')
  assert.ok(controller.getSnapshot().analysisDraft)
})

test('hosted processing and retries require consent and retain hosted provenance', async () => {
  let transcriptions = 0
  let fail = true
  const optionsSeen = []
  const controller = createWorkspace({
    ...dependencies,
    transcribeAudio: async () => { transcriptions++; return transcript },
    analyzeMeeting: (_meeting, options) => {
      optionsSeen.push(options)
      if (fail) throw new Error('Free quota exhausted')
      return { ...report, analysisMode: 'hosted', analysisModel: 'test-hosted-model', analysisProvider: 'groq' }
    },
  })
  await controller.initialize()
  await assert.rejects(controller.getSnapshot().process(new Blob(['fictional']), { ...details, analysisMode: 'hosted' }), /permission/)
  assert.equal(transcriptions, 0)
  await assert.rejects(controller.getSnapshot().process(new Blob(['fictional']), { ...details, analysisMode: 'hosted', cloudConsent: true }), /quota/)
  await assert.rejects(controller.getSnapshot().retryAnalysis(), /permission/)
  fail = false
  await controller.getSnapshot().retryAnalysis({ cloudConsent: true })
  assert.equal(transcriptions, 1)
  assert.ok(optionsSeen.every(o => o.mode === 'hosted' && o.cloudConsent === true))
  assert.equal(controller.getSnapshot().meeting.analysisMode, 'hosted')
  assert.equal(controller.getSnapshot().meeting.analysisProvider, 'groq')
  await controller.getSnapshot().save()
  const [saved] = await listMeetings()
  assert.equal(saved.analysisModel, 'test-hosted-model')
  assert.equal(saved.analysisProvider, 'groq')
  await assert.rejects(controller.getSnapshot().reanalyze('hosted'), /permission/)
})

test('switching away from hosted analysis removes the previous provider provenance', async () => {
  const controller = createWorkspace({
    transcribeAudio: async () => ({ transcript: 'Asha will draft notes.', segments: [{ id: 1, start: 0, text: 'Asha will draft notes.' }] }),
    analyzeMeeting: async (_meeting, options) => options.mode === 'hosted'
      ? { summary: 'Asha will draft notes.', tasks: [], decisions: [], questions: [], analysisMode: 'hosted', analysisModel: 'hosted-model', analysisProvider: 'groq' }
      : { summary: 'Draft notes.', tasks: [], decisions: [], questions: [], analysisMode: 'ollama', analysisModel: 'local-model' },
  })
  await controller.getSnapshot().process(new Blob(['fictional']), { title: 'Provider change', date: '2026-12-19', participants: ['Asha'], analysisMode: 'hosted', cloudConsent: true })
  await controller.getSnapshot().reanalyze('ollama')
  assert.equal(controller.getSnapshot().meeting.analysisMode, 'ollama')
  assert.equal(controller.getSnapshot().meeting.analysisModel, 'local-model')
  assert.equal(controller.getSnapshot().meeting.analysisProvider, undefined)
})
