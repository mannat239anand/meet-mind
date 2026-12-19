const PLACEHOLDERS = /^(unassigned|unknown|tbd|tba|n\/a|na|none|null|nobody|-+|\?+)$/i

function hasOwner(task) {
  if (typeof task.owner !== 'string') return false
  const name = task.owner.trim()
  return name !== '' && !PLACEHOLDERS.test(name)
}

function hasDeadline(task) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(task.deadline ?? ''))
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  // Round-trip check rejects impossible dates such as 2026-02-30.
  const date = new Date(y, mo - 1, d)
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d
}

// 1 point per known owner, 1 per valid deadline.
// score = points / (2 x task count) x 100, rounded. null when no tasks.
// Completion status is deliberately ignored.
export function calculateScore(tasks) {
  if (!Array.isArray(tasks)) return null
  const list = tasks.filter((t) => t && typeof t === 'object')
  if (list.length === 0) return null

  let points = 0
  for (const task of list) {
    if (hasOwner(task)) points += 1
    if (hasDeadline(task)) points += 1
  }
  return Math.round((points / (2 * list.length)) * 100)
}