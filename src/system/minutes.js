import { isIncludedTask } from './review.js'
import { buildReportInsights } from '../intelligence/index.js'
import pdfMake from 'pdfmake/build/pdfmake.js'
import fonts from 'pdfmake/build/vfs_fonts.js'

pdfMake.addVirtualFileSystem(fonts)
const ink = '#163C38'
const green = '#12685B'
const muted = '#49645F'
const indic = /[\u0900-\u097F]/
export const reviewReasonLabel = { no_owner: 'Owner not identified', no_deadline: 'No deadline identified', deadline_hedged: 'Deadline was tentative', from_instruction: 'Assignment was phrased as an instruction', request_not_accepted: 'Request was not explicitly accepted', conditional_promise_dropped: 'Conditional action was not added as a task' }

async function addHindiFont() {
  const { default: url } =
    await import('@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff?inline')
  const face = 'NotoDevanagari.woff'
  pdfMake.addVirtualFileSystem({ [face]: url.split(',')[1] })
  pdfMake.addFonts({ Hindi: { normal: face, bold: face } })
}

function rich(value) {
  return value
    .split(/([\u0900-\u097F\u200c\u200d]+)/)
    .filter(Boolean)
    .map((text) => (indic.test(text) ? { text, font: 'Hindi' } : { text }))
}

function time(seconds) {
  if (!Number.isFinite(seconds)) return '—'
  const s = Math.floor(seconds)
  return [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

function section(title) {
  return {
    text: title,
    fontSize: 14,
    bold: true,
    color: green,
    margin: [0, 16, 0, 6],
    headlineLevel: 1,
  }
}

function notes(rows, emptyMessage = 'None recorded') {
  if (!rows.length) return { text: emptyMessage, color: muted }
  return rows.map((row) => ({
    // Keep a short utterance with its timestamp. Long paragraphs must still paginate.
    unbreakable:
      row.text.length + (row.speaker?.length || 0) <= 240 &&
      !/[\r\n]/.test(row.text + (row.speaker || '')),
    columns: [
      { text: time(row.timestamp ?? row.start), width: 46, fontSize: 9, color: muted },
      { text: rich((row.speaker ? row.speaker + '  /  ' : '') + row.text) },
    ],
    margin: [0, 1, 0, 5],
  }))
}

function taskTable(tasks, insights, segments) {
  if (!tasks.length) return { text: 'No action items recorded', color: muted }
  return {
    fontSize: 9,
    table: {
      headerRows: 1,
      widths: ['*', 82, 73, 80],
      body: [
        ['Action item', 'Owner', 'Deadline', 'Status'].map((text) => ({
          text,
          fillColor: ink,
          color: 'white',
          bold: true,
        })),
        ...tasks.map((t) => [
          {
            stack: [
              { text: rich(t.description) },
              { text: 'Source ' + time(t.timestamp) + (t.evidenceQuote ? ' — ' + t.evidenceQuote : (segments.find((segment) => String(segment.id) === String(t.segmentId))?.text || '')), fontSize: 8, color: muted },
              ...insights.reviewItems.filter((item) => item.taskId != null && String(item.taskId) === String(t.id)).map((item) => ({ text: 'Review: ' + item.reasons.map((reason) => reviewReasonLabel[reason] || reason).join('; '), fontSize: 8, color: muted })),
            ],
          },
          { text: rich(t.owner || 'Unassigned') },
          t.deadline || 'No date',
          (t.status === 'done' ? 'Done' : 'Pending') +
            '\n' +
            (t.review === 'confirmed' ? 'Confirmed' : 'Needs review'),
        ]),
      ],
    },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingTop: () => 6,
      paddingBottom: () => 6,
      paddingLeft: () => 7,
      paddingRight: () => 7,
      fillColor: (i) => (i % 2 ? '#E9F4EF' : '#F6F8F7'),
    },
  }
}

export async function renderMinutes(m, { includeTranscript = false } = {}) {
  if (indic.test(JSON.stringify(m))) await addHindiFont()
  const tasks = m.tasks.filter(isIncludedTask)
  const insights = buildReportInsights(m, { ...m, tasks })
  const score = !insights.participantsListed ? 'N/A — no participants entered' :
    m.accountabilityScore == null ? 'Unscored' : m.accountabilityScore + '% accountability'
  const content = [
    { text: rich(m.title), fontSize: 25, bold: true, margin: [0, 0, 0, 6] },
    {
      text: [
        m.date,
        'Duration ' + time(m.duration),
        m.decisions.length + (m.decisions.length === 1 ? ' decision' : ' decisions'),
        tasks.length + (tasks.length === 1 ? ' task' : ' tasks'),
        score,
      ].join('    /    '),
      fontSize: 9,
      color: muted,
    },
    {
      text: rich('Participants: ' + (m.participants.join(', ') || 'Not listed')),
      margin: [0, 8, 0, 0],
    },
    section('Summary'),
    { text: rich(m.summary || 'No summary recorded') },
    ...(m.analysisState === 'failed' ? [{ text: 'Analysis is unavailable. Empty lists do not establish that the meeting had no tasks, decisions or open questions.', color: muted }] : []),
    ...(m.analysisWarnings?.length ? [{ text: 'Some analysis items need review. Unverified task suggestions are omitted until confirmed. Unverified decision and question suggestions are not included.', color: muted }] : []),
    section('Key discussion points'),
    notes(insights.keyPoints, 'No separate discussion points identified'),
    ...(insights.topics.length ? [{ text: rich('Topics: ' + insights.topics.join(', ')), fontSize: 9, color: muted, margin: [0, 7, 0, 0] }] : []),
    section('Decisions'),
    notes(m.decisions),
    section('Assigned actions'),
    taskTable(tasks.filter((task) => task.owner), insights, m.segments),
    section('Unassigned actions'),
    taskTable(tasks.filter((task) => !task.owner), insights, m.segments),
    section('Items to review'),
    notes(insights.reviewItems.map((item) => ({ ...item, text: item.text + ' — ' + item.reasons.map((reason) => reviewReasonLabel[reason] || reason).join('; ') })), 'No additional review flags'),
    section('Open questions'),
    notes(m.questions, m.analysisState === 'failed' ? 'Analysis unavailable' : m.analysisState === 'partial' ? 'No verified open questions extracted. Review the transcript.' : 'No unanswered questions found'),
  ]
  if (includeTranscript) {
    content.push(
      section('Transcript'),
      m.segments.length ? notes(m.segments) : { text: rich(m.transcript || 'No transcript') },
    )
  }
  return pdfMake
    .createPdf({
      info: { title: m.title, author: 'MeetMind' },
      pageSize: 'A4',
      pageMargins: [44, 65, 44, 52],
      defaultStyle: { font: 'Roboto', fontFeatures: { liga: false, clig: false }, fontSize: 10.5, lineHeight: 1.25, color: ink },
      header: {
        text: 'MEETMIND    /    MEETING MINUTES',
        fontSize: 9,
        bold: true,
        color: green,
        characterSpacing: 1,
        margin: [44, 31, 44, 0],
      },
      footer: (page, count) => ({
        columns: [m.date, { text: page + ' / ' + count, alignment: 'right' }],
        fontSize: 9,
        color: muted,
        margin: [44, 16, 44, 0],
      }),
      pageBreakBefore: (node, pages) =>
        node.headlineLevel === 1 && !pages.getFollowingNodesOnPage().length,
      content,
    })
    .getBlob()
}
