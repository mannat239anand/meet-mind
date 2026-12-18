// Turns transcript segments into sentences while keeping the evidence
// (segment id + start time) so every result can be traced to the transcript.

const ABBREVIATIONS = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'vs', 'e.g', 'i.e'])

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

export function splitSentences(segments) {
  const sentences = []
  if (!Array.isArray(segments)) return sentences

  for (const segment of segments) {
    const clean = cleanText(segment?.text)
    if (!clean) continue

    for (const part of splitText(clean)) {
      const text = part.trim()
      if (text) {
        sentences.push({
          segmentId: segment.id,
          timestamp: segment.start, // keep 0 as 0, never replace it
          text,
        })
      }
    }
  }
  return sentences
}