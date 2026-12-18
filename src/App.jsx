import Workspace from './ui/Workspace.jsx'
import { startRecording } from './audio/index.js'

// Shared shape only. Member 4 will replace the placeholders during integration.
function unavailable() {
  throw new Error('This action is not connected yet.')
}

const app = {
  meeting: null,
  audio: null,
  history: [],
  busy: false,
  message: 'Base project ready. Meeting features are not connected yet.',
  startRecording,
  process: unavailable,
  editTask: unavailable,
  save: unavailable,
  open: unavailable,
  remove: unavailable,
  exportPDF: unavailable,
  clear: unavailable,
}

export default function App() {
  return <Workspace app={app} />
}
