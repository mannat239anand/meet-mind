// This covers the production site and its PDF assets, not runtime speech models.
export async function registerShell() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return false
  try {
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true })
    }
    const registration = await navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js')
    const worker = registration.installing
    if (worker && !registration.active) {
      await new Promise((resolve, reject) => {
        const changed = () => {
          if (worker.state === 'redundant') reject(new Error('Installation failed'))
          if (worker.state === 'activated') resolve()
        }
        worker.addEventListener('statechange', changed)
        changed()
      })
    }
    return Boolean(registration.active)
  } catch {
    return false
  }
}
