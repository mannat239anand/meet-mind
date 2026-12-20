import { pathToFileURL } from 'node:url'
import { corpus } from './report-corpus.js'
import { analyzeMeeting, buildReportInsights } from './index.js'

export function corpusMeeting(example) {
  return {
    date: example.date, participants: example.participants,
    segments: example.lines.map((text, i) => ({ id: i + 1, start: i, end: i + 1, text })),
  }
}

const key = (id, text) => JSON.stringify([id, text])

export function evaluateCorpus() {
  const totals = Object.fromEntries(['tasks', 'decisions', 'questions'].map((k) =>
    [k, { truePositive: 0, falsePositive: 0, falseNegative: 0 }]))
  let matchedTasks = 0
  let correctOwners = 0
  let correctDeadlines = 0
  const details = []
  for (const example of corpus) {
    const meeting = corpusMeeting(example)
    const actual = analyzeMeeting(meeting)
    const insights = buildReportInsights(meeting, actual)
    const expected = example.expected
    const missingReasons = expected.reasons.filter(([id, reason]) =>
      !insights.reviewItems.some((r) => r.segmentId === id && r.reasons.includes(reason)))
    const differences = {}
    for (const category of ['tasks', 'decisions', 'questions']) {
      const predicted = actual[category].map((row) => key(row.segmentId, row.description ?? row.text))
      const labels = expected[category].map(([id, text]) => key(id, text))
      const remaining = new Set(labels)
      let tp = 0
      const extra = []
      for (const p of predicted) {
        if (remaining.delete(p)) tp++
        else extra.push(JSON.parse(p))
      }
      totals[category].truePositive += tp
      totals[category].falsePositive += extra.length
      totals[category].falseNegative += remaining.size
      if (extra.length || remaining.size) differences[category] = { extra, missing: [...remaining].map(JSON.parse) }
    }
    for (const task of actual.tasks) {
      const label = expected.tasks.find(([id, text]) => id === task.segmentId && text === task.description)
      if (!label) continue
      matchedTasks++
      if (task.owner === label[2]) correctOwners++
      if (task.deadline === label[3]) correctDeadlines++
      if (task.owner !== label[2] || task.deadline !== label[3]) {
        differences.fields ??= []
        differences.fields.push({ segmentId: task.segmentId, owner: task.owner, deadline: task.deadline, expected: label.slice(2) })
      }
    }
    if (missingReasons.length) differences.missingReasons = missingReasons
    details.push({ name: example.name, differences })
  }
  for (const value of Object.values(totals)) {
    const { truePositive: tp, falsePositive: fp, falseNegative: fn } = value
    value.precision = tp + fp ? tp / (tp + fp) : null
    value.recall = tp + fn ? tp / (tp + fn) : null
  }
  return { totals, fields: { matchedTasks, correctOwners, correctDeadlines }, details }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(evaluateCorpus(), null, 2))
