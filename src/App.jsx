import { useEffect, useSyncExternalStore } from 'react'
import Workspace from './ui/Workspace.jsx'
import { startRecording, transcribeAudio, prepareModel, getModelStatus } from './audio/index.js'
import { analyzeWithHosted } from './intelligence/hosted-client.js'
import { analyzeWithOllama } from './intelligence/ollama-client.js'
import { analyzeMeeting, calculateScore } from './intelligence/index.js'
import { createWorkspace } from './system/controller.js'
import { registerShell } from './system/offline.js'

const workspace = createWorkspace({
  startRecording,
  transcribeAudio,
  prepareModel,
  getModelStatus,
  analyzeMeeting: (meeting, options) => options?.mode === 'hosted'
    ? analyzeWithHosted(meeting, options)
    : options?.mode === 'ollama'
    ? analyzeWithOllama(meeting)
    : { ...analyzeMeeting(meeting), analysisMode: 'local', analysisModel: null },
  calculateScore,
})

registerShell().then(workspace.setShellCached)

export default function App() {
  const app = useSyncExternalStore(workspace.subscribe, workspace.getSnapshot)

  useEffect(() => {
    workspace.initialize()
    const updateNetwork = () => workspace.setOnline(navigator.onLine)
    window.addEventListener('online', updateNetwork)
    window.addEventListener('offline', updateNetwork)
    window.addEventListener('focus', workspace.updateDay)
    const timer = setInterval(workspace.updateDay, 60000)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', workspace.updateDay)
      window.removeEventListener('online', updateNetwork)
      window.removeEventListener('offline', updateNetwork)
    }
  }, [])

  return <Workspace app={app} />
}
