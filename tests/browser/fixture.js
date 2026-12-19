// Only the disposable Playwright build imports this file. No real microphone or models.
import { useEffect } from 'react'

export default function TestWorkspace({ app }) {
  useEffect(() => {
    window.testApp = app
  }, [app])
  return 'Test workspace'
}

export async function startRecording() {
  throw new Error('Use a synthetic input file in this test.')
}

export async function transcribeAudio(blob, progress) {
  progress('Loading the synthetic transcript')
  const segments = Array.from({ length: 360 }, (_, i) => ({
    id: i,
    start: i * 10,
    end: (i + 1) * 10,
    speaker: i % 2 ? 'Asha' : 'Sam',
    text:
      'Segment ' +
      (i + 1) +
      '. We reviewed the next design revision and agreed to send the updated drawings to the project team before Friday.',
    audio: blob,
  }))
  return {
    segments,
    duration: 3600,
    language: 'en',
    transcript: segments.map((s) => s.text).join(' '),
    audio: blob,
  }
}

export function calculateScore(tasks) {
  if (!tasks.length) return null
  const filled = tasks.reduce(
    (n, t) => n + Number(Boolean(t.owner)) + Number(Boolean(t.deadline)),
    0,
  )
  return Math.round((50 * filled) / tasks.length)
}

export function analyzeMeeting(meeting) {
  const { segments } = meeting
  if ('audio' in meeting || segments.some((segment) => 'audio' in segment)) {
    throw new Error('Audio reached the analysis boundary')
  }
  const tasks = segments.slice(0, 45).map(({ id, start }) => ({
    id,
    description: 'Send revision ' + (id + 1) + ' to the design team',
    owner: id ? 'Sam' : null,
    deadline: '2026-12-18',
    status: 'pending',
    segmentId: id,
    timestamp: start,
  }))
  return {
    summary: 'The team approved the revisions. अगली बैठक शुक्रवार को होगी।',
    decisions: segments.slice(45, 60).map(({ id, start }) => ({
      text: 'Approve design revision ' + (id - 44),
      timestamp: start,
      segmentId: id,
    })),
    questions: [{ text: 'Who approves the final budget?', timestamp: 3590, segmentId: 359 }],
    tasks,
    accountabilityScore: calculateScore(tasks),
  }
}

// Synthetic cache status for the archive-only test build.
export async function getModelStatus() { return { cached: false } }
export async function prepareModel() { return { cached: true } }
