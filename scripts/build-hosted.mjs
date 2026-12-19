import { spawn } from 'node:child_process'
const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEFAULT_ANALYSIS_MODE: 'hosted', VITE_LOCAL_OLLAMA_ENABLED: 'false' },
})
child.on('error', () => { console.error('Could not start the hosted build.'); process.exitCode = 1 })
child.on('exit', code => { process.exitCode = code ?? 1 })
