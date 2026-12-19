import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Called only by server entry points. Never imported by the browser application.
export function loadServerEnv() {
  const path = fileURLToPath(new URL('../.env.server.local', import.meta.url))
  if (existsSync(path)) process.loadEnvFile(path)
}
export function hostedSettings() {
  return {
    apiKey: process.env.GROQ_API_KEY || '',
    freePlanConfirmed: process.env.GROQ_FREE_PLAN_CONFIRMED === 'true',
  }
}
