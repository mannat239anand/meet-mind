// Unverified model candidates need explicit human confirmation before inclusion.
export function isIncludedTask(task) {
  return task.review !== 'rejected' &&
    (task.evidenceStatus !== 'unverified' || task.review === 'confirmed')
}
