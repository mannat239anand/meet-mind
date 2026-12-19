import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { ollamaPlugin } from './server/ollama.js'
import { hostedPlugin } from './server/groq.js'
import { loadServerEnv, hostedSettings } from './server/env.js'

loadServerEnv()
export default defineConfig({
  plugins: [
    react(),
    ollamaPlugin({ model: process.env.OLLAMA_MODEL || 'qwen3:4b' }),
    hostedPlugin(hostedSettings()),
  ],
})
