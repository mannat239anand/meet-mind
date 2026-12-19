import { normalize } from './text.js'

// Turns transcript segments into sentences while keeping the evidence
// (segment id + start time, and the speaker if supplied) so every result
// can be traced back to the transcript.

const ABBREVIATIONS = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'vs', 'e.g', 'i.e'])
const TERMINAL = /[.!?\u0964\u0965]["')\]]*$/
const MAX_GAP_SECONDS = 3

// Words that cannot end a sentence: if a segment stops on one of these,
// the sentence almost certainly continues in the next segment.
const DANGLING = new Set([
  'to', 'will', 'would', 'can', 'could', 'should', 'must', 'shall', 'may', 'might',
  'not', 'and', 'or', 'but', 'if', 'the', 'a', 'an', 'of', 'for', 'with', 'by',
  'is', 'are', 'was', 'were', 'be', 'been', 'have', 'has', 'had',
])

export function cleanText(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}

function endsWithAbbreviation(chunk) {
  const m = /(?:^|[\s(])([A-Za-z.]+?)\.$/.exec(chunk)
  return Boolean(m) && ABBREVIATIONS.has(m[1].toLowerCase())
}

// Split after . ! ? or the Hindi danda (। ॥) when followed by whitespace,
// then glue back pieces that only ended on an abbreviation like "Dr."
// Decimals, versions, emails and URLs have no space after the dot, so they stay whole.
function splitText(clean) {
  const out = []
  for (const part of clean.split(/(?<=[.!?\u0964\u0965])\s+/)) {
    if (out.length > 0 && endsWithAbbreviation(out[out.length - 1])) {
      out[out.length - 1] += ' ' + part
    } else {
      out.push(part)
    }
  }
  return out
}

// True when text stops mid-sentence (see DANGLING above).
function endsIncomplete(text) {
  const t = normalize(text).trim()
  if (!t || TERMINAL.test(t)) return false
  if (t.endsWith(',')) return true
  if (/(?:n't|'ll|'ve|'d|'re)$/i.test(t)) return true
  const last = /(\p{L}+)$/u.exec(t)
  return Boolean(last) && DANGLING.has(last[1].toLowerCase())
}

function sameSpeaker(a, b) {
  return (a ?? null) === (b ?? null)
}

function gapOk(previousEnd, nextStart) {
  if (typeof previousEnd === 'number' && typeof nextStart === 'number') {
    return nextStart - previousEnd <= MAX_GAP_SECONDS
  }
  return true
}

function makeSentence(segment, text) {
  const sentence = { segmentId: segment.id, timestamp: segment.start, text } // zero stays zero
  if (segment.speaker) sentence.speaker = segment.speaker
  return sentence
}

export function splitSentences(segments) {
  const sentences = []
  if (!Array.isArray(segments)) return sentences

  let carry = null // an unfinished sentence waiting for the next segment
  let carryEnd = null

  for (const segment of segments) {
    const clean = cleanText(segment?.text)
    if (!clean) continue

    const built = splitText(clean)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((text) => makeSentence(segment, text))
    if (built.length === 0) continue

    if (carry) {
      if (sameSpeaker(carry.speaker, segment.speaker) && gapOk(carryEnd, segment.start)) {
        built[0] = {
          ...carry,
          text: `${carry.text} ${built[0].text}`,
          segmentIds: [...(carry.segmentIds ?? [carry.segmentId]), segment.id],
        }
      } else {
        sentences.push(carry)
      }
      carry = null
    }

    built.forEach((sentence, i) => {
      if (i === built.length - 1 && endsIncomplete(sentence.text)) {
        carry = sentence
        carryEnd = segment.end
      } else {
        sentences.push(sentence)
      }
    })
  }

  if (carry) sentences.push(carry)
  return sentences
}