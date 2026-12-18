import './workspace.css'

export default function Workspace({ app }) {
  return (
    <main className="workspace">
      <img src="/favicon.svg" alt="" width="64" height="64" />
      <h1>MeetMind</h1>
      <p role="status">{app.message}</p>
    </main>
  )
}
