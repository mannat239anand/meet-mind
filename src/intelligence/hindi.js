// Local Hindi and Hinglish patterns. Match normalized words while keeping
// transcript text and evidence unchanged in the caller.
import { normalize } from './text.js'

export function hindiWords(text) {
  return normalize(text).toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
}

const CONSONANTS = {
  क:'k', ख:'kh', ग:'g', घ:'gh', ङ:'ng', च:'ch', छ:'chh', ज:'j', झ:'jh', ञ:'ny',
  ट:'t', ठ:'th', ड:'d', ढ:'dh', ण:'n', त:'t', थ:'th', द:'d', ध:'dh', न:'n',
  प:'p', फ:'ph', ब:'b', भ:'bh', म:'m', य:'y', र:'r', ल:'l', व:'v', श:'sh', ष:'sh', स:'s', ह:'h',
}
const VOWELS = { अ:'a', आ:'aa', इ:'i', ई:'ee', उ:'u', ऊ:'oo', ए:'e', ऐ:'ai', ओ:'o', औ:'au' }
const MATRAS = { 'ा':'aa', 'ि':'i', 'ी':'ee', 'ु':'u', 'ू':'oo', 'े':'e', 'ै':'ai', 'ो':'o', 'ौ':'au', '्':'' }

function romanName(value) {
  let out = ''
  let pending = false
  for (const ch of normalize(value).toLowerCase()) {
    if (CONSONANTS[ch]) {
      if (pending) out += 'a'
      out += CONSONANTS[ch]
      pending = true
    } else if (ch in MATRAS) {
      out += MATRAS[ch]
      pending = false
    } else if (VOWELS[ch]) {
      if (pending) out += 'a'
      out += VOWELS[ch]
      pending = false
    } else if (ch === 'ं' || ch === 'ँ') {
      if (pending) out += 'a'
      out += 'n'
      pending = false
    } else if (ch !== '़') {
      if (pending) out += 'a'
      pending = false
      out += ch
    }
  }
  return out.replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u')
}

// Only use transliteration across scripts. Callers still require a unique
// participant match before assigning a speaker.
export function sameHindiName(a, b) {
  const first = normalize(a).trim().toLowerCase()
  const second = normalize(b).trim().toLowerCase()
  if (first === second) return true
  if (/[\u0900-\u097f]/.test(first) === /[\u0900-\u097f]/.test(second)) return false
  return romanName(first) === romanName(second)
}

function wordSequenceAt(words, name, start) {
  const parts = hindiWords(name)
  return parts.length > 0 && parts.every((word, i) => sameHindiName(word, words[start + i] ?? ''))
}

const HINDI = /[\u0900-\u097f]|\b(?:main|maine|hum|humne|tum|aap|kaun|kab|kahan|kyun|kya|bhej\w*|banay\w*|karega|karegi|karenge|karunga|karungi|kiya|kiye|kar|taiyar|tayyar|liye|tak|kal|aaj|parso|shukravaar|shukravar|somvaar|somvar|mangalvar|budhvar|guruvaar|shanivar|shayad|nahi|nahin|aur)\b/i
export const hasHindi = (text) => HINDI.test(normalize(text))

const NEGATIVE = /^(?:nahi|nahin|na|mat|नहीं|नही|मत|न)$/
const UNCERTAIN = /^(?:shayad|shayd|shaayad|mumkin|perhaps|maybe|शायद|संभव|शायद)$/
const CONDITIONAL = /^(?:agar|yadi|yagar|अगर|यदि|यदि)$/
const FUTURE = /^(?:kar(?:unga|ungi|enge|ega|egi)|karenge|karega|karegi|bhej(?:unga|ungi|enge|ega|egi)|(?:ban|de|le|rakh|dekh|janch|jaanch|sambhal|taiyar|tayyar|likh)(?:unga|ungi|enge|ega|egi)|banay(?:ega|egi|enge|unga|ungi)|ban(?:aunga|aungi|ayenge)|करूंगा|करूँगा|करूंगी|करूँगी|करेंगे|करेगा|करेगी|भेजूंगा|भेजूँगा|भेजूंगी|भेजूँगी|भेजेंगे|भेजेगा|भेजेगी|बनाएगा|बनाएगी|बनाएंगे|बनाएँगे|लिखेगा|लिखेगी|लिखेंगे|देखेगा|देखेंगे)$/u
const ACTION = /^(?:kar|karo|karein|karen|kijiye|kiye|kiya|bhej|bhejo|bhejiye|bana|banao|banaye|do|dena|de|le|likh|review|approve|submit|send|prepare|book|update|check|call|organize|कर|करो|करें|करिए|किया|किए|भेज|भेजो|भेजें|भेजिए|बना|बनाओ|बनाएं|दो|देना|दे|लिख|तैयार|जाँच|जांच|रिव्यू|सबमिट)$/u
const REQUEST_END = /^(?:do|dena|karo|kijiye|karein|karen|please|करो|करें|करिए|दो|दीजिए|भेजो|भेजें|भेजिए|बनाओ|बनाएं)$/u
const QUESTION = /^(?:kaun|kon|kab|kahan|kahaan|kyun|kyon|kaise|kitna|kitne|kya|कौन|कब|कहाँ|कहां|क्यों|कैसे|कितना|कितने|क्या)$/u
const FIRST = /^(?:main|mai|mein|मैं|मै)$/u
const RECIPIENT = /^(?:ko|को|to|se|से|ke|के|ki|की|ka|का)$/u

export function hindiUncertain(text) {
  if (!hasHindi(text)) return false
  const words = hindiWords(text)
  return words.some((w, i) => {
    if (UNCERTAIN.test(w) && isDateWord(words[i + 1] ?? '')) return false
    return NEGATIVE.test(w) || UNCERTAIN.test(w) || CONDITIONAL.test(w)
  })
}

function isDateWord(word) {
  return DAYS.some((names) => names.includes(word)) || /^(?:kal|aaj|aj|parso|parson|कल|आज|परसों|परसो)$/.test(word)
}

export function hindiHedgedDate(text) {
  if (!hasHindi(text)) return false
  const words = hindiWords(text)
  return words.some((w, i) => UNCERTAIN.test(w) && isDateWord(words[i + 1] ?? ''))
}

export function hindiQuestion(text) {
  if (!hasHindi(text)) return false
  const words = hindiWords(text)
  if (!words.some((w) => QUESTION.test(w))) return false
  // "kya" at the start or end marks a yes/no question.
  return words.some((w) => QUESTION.test(w) && !/^(?:kya|क्या)$/.test(w)) ||
    /^(?:kya|क्या)$/.test(words[0] ?? '') || /^(?:kya|क्या)$/.test(words.at(-1) ?? '')
}

export function hindiDecision(text) {
  if (!hasHindi(text) || hindiUncertain(text) || hindiQuestion(text)) return false
  const words = hindiWords(text).join(' ')
  return /(?:^| )(?:decide|decided|agree|agreed|approve|approved|confirm|confirmed|tay|taye|manzoor| मंजूर|तय|मंजूर|मंज़ूर|स्वीकृत) (?:kar )?(?:kiya|kiye|kaya|hua|hai|है|हुआ|किया|किए|कर दिया|करेगा)(?: |$)/u.test(words) ||
    /(?:^| )(?:फैसला|फ़ैसला|faisla|faasla) (?:kiya|hua|किया|हुआ)(?: |$)/u.test(words) ||
    /(?:^| )(?:decided|agreed|approved|confirmed)(?: |$)/i.test(words) && /(?:^| )(?:humne|हमने|team|टीम|sabne|सबने)(?: |$)/u.test(words)
}

export function hindiCommitment(text) {
  if (!hasHindi(text) || hindiQuestion(text) || hindiUncertain(text)) return false
  const words = hindiWords(text)
  return words.some((w) => FUTURE.test(w)) ||
    words.some((w, i) => /^(?:karna|karni|bhejna|bhejni|करना|करनी|भेजना|भेजनी|बनाना)$/.test(w) &&
      /^(?:hai|hain|है|हैं)$/.test(words[i + 1] ?? '')) ||
    (words.some((w) => ACTION.test(w)) && words.some((w) => REQUEST_END.test(w)))
}

export function hindiRequestOwner(text, participants) {
  if (!hasHindi(text) || hindiUncertain(text)) return null
  const words = hindiWords(text)
  const names = (Array.isArray(participants) ? participants : [])
    .map((name) => ({ name, words: hindiWords(name) }))
    .filter((n) => n.words.length)
    .sort((a, b) => b.words.length - a.words.length)
  for (const item of names) {
    if (!wordSequenceAt(words, item.name, 0)) continue
    if (RECIPIENT.test(words[item.words.length] ?? '')) continue
    const rest = words.slice(item.words.length)
    if (rest.some((w) => ACTION.test(w)) && rest.some((w) => REQUEST_END.test(w))) return item.name
  }
  return null
}

export function hindiOwner(text, participants, speaker) {
  const source = normalize(text).replace(
    /^.*?(?:decide kiya|agree kiya|confirm kiya|तय किया|फैसला किया|निर्णय लिया)\s+(?:ki|कि)\s+/iu, ''
  )
  let words = hindiWords(source)
  // Drop introductory phrases before the subject when separated by a comma.
  const raw = source
  if (raw.includes(',')) {
    const parts = raw.split(',')
    if (!hindiWords(parts[0]).some((w) => FIRST.test(w))) words = hindiWords(parts.slice(1).join(','))
  }
  if (FIRST.test(words[0] ?? '')) return speaker ?? null
  const names = (Array.isArray(participants) ? participants : [])
    .map((name) => ({ name, words: hindiWords(name) })).filter((n) => n.words.length)
  const matches = []
  for (const item of names.sort((a, b) => b.words.length - a.words.length)) {
    for (let i = 0; i <= words.length - item.words.length; i++) {
      if (!wordSequenceAt(words, item.name, i)) continue
      if (RECIPIENT.test(words[i + item.words.length] ?? '')) continue
      if (i > 0 && /^(?:aur|और)$/.test(words[i - 1])) return null
      if (/^(?:aur|और)$/.test(words[i + item.words.length] ?? '')) return null
      matches.push(item.name)
      break
    }
  }
  if (words.some((w) => /^(?:hum|humne|हम|हमने|we)$/i.test(w))) return null
  return new Set(matches).size === 1 ? matches[0] : null
}

export function splitHindiClauses(text) {
  const parts = String(text).split(/\s+(?:aur|और)\s+/giu)
  if (parts.length < 2) return [text]
  const result = []
  let current = parts[0]
  for (const next of parts.slice(1)) {
    // A shared subject has no action before the conjunction.
    const actionable = (part) => hindiCommitment(part) || /\b(?:will|must|needs? to|has to|have to)\b/i.test(part)
    if (actionable(current) && actionable(next)) {
      result.push(current)
      current = next
    } else {
      current += ' ' + next
    }
  }
  result.push(current)
  return result
}

const DAYS = [
  ['ravivaar', 'ravivar', 'रविवार'],
  ['somvaar', 'somvar', 'monday', 'सोमवार'],
  ['mangalvaar', 'mangalvar', 'tuesday', 'मंगलवार'],
  ['budhvaar', 'budhvar', 'wednesday', 'बुधवार'],
  ['guruvar', 'guruvaar', 'thursday', 'गुरुवार', 'बृहस्पतिवार'],
  ['shukravaar', 'shukravar', 'friday', 'शुक्रवार'],
  ['shanivaar', 'shanivar', 'saturday', 'शनिवार'],
]

export function hindiDeadline(text, reference) {
  if (!hasHindi(text)) return null
  const words = hindiWords(text)
  const candidates = []
  words.forEach((word, i) => {
    let day = DAYS.findIndex((names) => names.includes(word))
    let offset = null
    if (/^(?:aaj|aj|आज)$/.test(word)) offset = 0
    if (/^(?:kal|कल)$/.test(word)) offset = 1
    if (/^(?:parso|parson|परसों|परसो)$/.test(word)) offset = 2
    if (day < 0 && offset === null) return
    const explicit = /^(?:tak|तक)$/.test(words[i + 1] ?? '') ||
      /^(?:by|before|due)$/.test(words[i - 1] ?? '')
    candidates.push({ day, offset, explicit })
  })
  if (!candidates.length) return null
  const selected = candidates.find((c) => c.explicit) ?? candidates[0]
  const date = new Date(reference)
  date.setDate(date.getDate() + (selected.offset ?? ((selected.day - date.getDay() + 7) % 7)))
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function hindiQuestionKind(text) {
  const words = hindiWords(text)
  if (words.some((w) => /^(?:kaun|kon|कौन)$/.test(w))) return 'who'
  if (words.some((w) => /^(?:kab|कब)$/.test(w))) return 'when'
  if (words.some((w) => /^(?:kahan|kahaan|कहाँ|कहां)$/.test(w))) return 'where'
  if (words.some((w) => /^(?:kyun|kyon|क्यों)$/.test(w))) return 'why'
  if (hindiQuestion(text)) return 'yesno'
  return null
}

// Match a small set of common meeting terms across scripts and English.
const TOPICS = [
  ['report', /^(?:report|रिपोर्ट)$/],
  ['budget', /^(?:budget|बजट)$/],
  ['slides', /^(?:slides|slide|स्लाइड|स्लाइड्स)$/],
  ['meeting', /^(?:meeting|मीटिंग|बैठक)$/],
  ['launch', /^(?:launch|लॉन्च)$/],
  ['send', /^(?:send|sending|sent|bhej\w*|भेज[\p{L}\p{M}]*)$/u],
  ['approve', /^(?:approve|approved|approval|manzoor|मंजूर|मंज़ूर|स्वीकृत)$/],
  ['review', /^(?:review|reviewing|रिव्यू|समीक्षा)$/],
  ['prepare', /^(?:prepare|preparing|taiyar|tayyar|तैयार)$/],
  ['release', /^(?:release|रिलीज)$/],
  ['demo', /^(?:demo|डेमो)$/],
]

export function hindiSharesTopic(a, b) {
  const topics = (text) => {
    const words = hindiWords(text)
    return new Set(TOPICS.filter(([, pattern]) => words.some((w) => pattern.test(w))).map(([key]) => key))
  }
  const first = topics(a)
  return [...topics(b)].some((key) => first.has(key))
}
