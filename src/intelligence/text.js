// Used only for matching. The original text is never changed,
// so transcript evidence stays exactly as spoken.
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '') // zero-width characters
    .replace(/[\u2018\u2019\u201B\u02BC\u2032]/g, "'") // curly apostrophes
    .replace(/[\u201C\u201D]/g, '"')
}