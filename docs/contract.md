# MeetMind shared contract

These names let the four members work independently. Member 4 supplies a live app object. The base UI still renders only the heading and status. The audio and analysis functions throw until their owners implement them. Catch failures in event handlers and display app.message. Disable repeated actions while app.busy is true.

## Member 1 · Workspace

Keep the default export `Workspace({ app })` in `src/ui/Workspace.jsx`. Member 4 supplies the following through `src/App.jsx`.

| Input | Meaning |
| --- | --- |
| `app.meeting` | Current meeting or null |
| `app.audio` | Temporary audio Blob or null |
| `app.recording` | True while recorder controls are active, including when paused. Disable unrelated meeting actions during recording. |
| `app.liveText` | Latest provisional caption. Render as plain text and replace it on every update. |
| `app.history` | List of saved meetings, initially empty |
| `app.busy`, `app.message` | Boolean processing state and visible status text |

| Action | Result |
| --- | --- |
| `app.startRecording()` | Request recorder controls after user consent |
| `app.process(blob, details)` | Process a local file or recording with the supplied meeting details |
| `app.editTask(id, patch)` | Apply the changed fields to a task in the open meeting |
| `app.save()` | Save or update the open meeting |
| `app.open(id)`, `app.remove(id)` | Open or delete a saved meeting by meeting ID |
| `app.exportPDF()` | Request the current meeting minutes as a PDF |
| `app.clear()` | Close the current meeting without deleting saved history |

Meeting details contain `title`, `date` (local YYYY-MM-DD) and `participants` (an array of names). A meeting combines its unique `id`, those details, the transcription fields and the analysis fields.

For microphone input, keep the controls returned by `await app.startRecording()` in a React ref. Use those controls for pause and resume. On Stop, await `controls.stop()` and pass its Blob to `await app.process(blob, details)`. On Cancel, await `controls.cancel()` and skip processing. Clear the ref in either case. Await `app.clear()` when closing the session. It also cancels any active recorder. Ask before discarding unsaved edits.

## Member 2 · src/audio/index.js

- `startRecording({ onPartialText } = {})` resolves to controls named `pause`, `resume`, `stop` and `cancel`. Calling `stop()` resolves to a Blob. Cancelling discards the recording. Release microphone tracks on stop, cancellation and failure.
- Live captions are deferred for the prototype. The optional onPartialText callback remains compatible with the controller but has no current interface requirement. Transcription runs after recording stops.
- `transcribeAudio(blob, onProgress)` sends status text to the callback and resolves to an object with `transcript`, `duration`, `language` and `segments`.
- Each segment has a unique numeric `id`, `start`, `end` and `text`. All recording times and durations use seconds. Zero is valid.

## Member 3 · src/intelligence/index.js

- `analyzeMeeting(meeting)` takes the meeting details and transcription. It returns `summary` (text), `tasks`, `decisions`, `questions` (arrays) and `accountabilityScore`.
- Each task has `id`, `description`, `owner`, `deadline`, `status`, `segmentId` and `timestamp`. Use null for a missing owner or deadline. Deadlines use local YYYY-MM-DD. Initial task status is `pending`, completed status is `done`.
- Decisions and questions contain `text`, `segmentId` and `timestamp`. Use the original segment ID and start time for evidence.
- `calculateScore(tasks)` returns a whole percentage of filled owner and deadline fields or null for no tasks. Keep scoring synchronous. Analysis may return a result or a promise.

## Member 4 · src/system/index.js and src/App.jsx

- `saveMeeting(meeting)`, `listMeetings()` and `deleteMeeting(id)` are asynchronous. Store tasks inside each meeting. Saving an existing ID updates that meeting.
- `exportMeeting(meeting)` downloads minutes for the current meeting without saving it to history.
- Keep raw audio in memory only. Closing a meeting releases audio. Saved text and timestamps should remain usable without playback. Local rules and Ollama do not send meeting data to cloud services. The optional hosted mode sends normalized transcript details only after explicit permission, as documented below.

## Additional app controls

The original names above still work. Use these additions when the controller and interface branches meet.

| Member 1 can use | Expected behaviour |
| --- | --- |
| `app.dirty` | Ask about unsaved edits before opening, clearing or replacing the current meeting. |
| `app.refresh()` | Reload saved history from this browser. History is also loaded on startup. |
| `app.search({ query, from, to })` | Search titles, with optional inclusive local dates. Returns matching history rows. |
| `app.editTask(id, { review })` | Set review to unreviewed, confirmed or rejected. Rejected items remain reviewable but do not contribute to minutes, reminders or scores. Save after editing. |
| `app.dashboard` | Saved tasks, pending items, decisions, changes and totals. Totals include meetings, seconds, tasks, completed, pending, overdue and decisions. Each task includes meetingId, meetingTitle and overdue. |
| `app.dashboard.reminders` | In-app list of pending tasks due today or earlier, sorted by deadline. Recomputed on save, refresh, focus or day change. No emails or scheduled background messages. |
| `app.linkDecision(index, { meetingId, segmentId })` | Mark a decision in the current meeting as replacing an earlier one. Pass null to remove the link. Save to surface it in dashboard.changes. Only human-confirmed links are tracked. |
| `app.openArchive(id)`, `app.downloadArchive(id)` | Open the saved PDF in a new tab from a user click or download it. Use download if pop-ups are blocked. |
| `app.archivedPDF(id)` | Resolve to the saved PDF Blob for a viewer. Revoke temporary viewer URLs on close. |
| `app.exportPDF({ includeTranscript: true })` | Download current minutes with a transcript. Normal saves and exports leave it out of the PDF. The meeting record retains text and segments. |
| `app.clearAll(confirmation)` | Clear this site's MeetMind meetings and archived PDFs only after the user types DELETE ALL. |
| `app.prepareOffline()`, `app.checkModel()`, `app.modelStatus` | Prepare the default Base model and runtime, refresh readiness, and read the status. Ready means modelStatus.cached is true. Errors release busy state and preserve the open meeting. |
| `app.online`, `app.shellCached` | Browser network indicator and production shell registration state. Neither confirms speech model availability. |

Member 2 should return final segments with stable numeric IDs. A speaker label can go in the optional segment field `speaker`. The app calls transcribeAudio once a Blob is ready. Runtime speech models need their own explicit caching policy.

Member 3 should return the complete analysis for each new recording. The controller sends only normalized meeting fields to analysis and strips extra audio fields. The controller supplies only non-rejected tasks to that function. Use one unambiguous source segment per linked decision.

Member 4 owns the production service worker. The build script writes dist/sw.js from the static asset list. It ignores arbitrary runtime requests, private audio and archived PDFs. Visitors never supply API keys. Optional hosted analysis requires a server credential supplied by the app owner, never exposed to the frontend.

The integrated App supplies Member 2's prepareModel and getModelStatus to the controller. Model preparation is separate from meeting processing and does not require a recording. Preserve transformers-cache during shell updates.

## Local LLM analysis

The New Meeting form passes analysisMode as ollama or local in the details argument to app.process. The controller supplies it as the mode option to the injected analysis function. App routes ollama to the same-origin /api/analysis endpoint. Vite development and preview expose that local endpoint through server/ollama.js.

app.reanalyze('ollama') regenerates analysis from the open transcript. It preserves the current meeting and audio on failure, and marks successful results unsaved. The interface confirms replacement of existing suggested items first.

Meeting records include analysisMode, analysisModel and optional evidenceQuote fields on extracted items. Older records default to local rules. The optional evidenceQuote is shown for task review and retained when saving. The analysis API validates exact quotes and maps source IDs and timestamps from the input. It does not accept model-supplied status, timestamps or calendar dates.

## Response recovery

Analysis can include analysisState (complete, partial or failed), analysisWarnings and analysisSuggestions. The latter holds unverified decision and question candidates separately from the main arrays. Each task can include evidenceStatus and sourceNote. Unverified task candidates require explicit review confirmed before contributing to scores, reminders, dashboard totals or PDF action items. Human confirmation preserves the original evidence status. Older records without these fields retain their existing behaviour.

The controller retains a transcribed draft in memory when model analysis fails. app.analysisDraft exposes its normalized meeting fields and error, never a raw audio field. app.retryAnalysis retries only analysis. app.openTranscriptDraft opens it as explicitly unanalysed so text can be saved. app.discardAnalysisDraft discards it. The internal Blob remains in memory only. A failed replacement or reanalysis preserves existing results and edits. Opening or closing an unrelated saved meeting does not silently erase the retained draft.

## Optional hosted LLM analysis

analysisMode may also be hosted. app.process(blob, { ...details, analysisMode: 'hosted', cloudConsent: true }) requires explicit permission before transcription or a provider call. App routes it through src/intelligence/hosted-client.js to POST /api/hosted-analysis. The endpoint uses the owner's server credential and a fixed Groq model. GET /api/hosted/status exposes configuration and shared allowance status without secrets. No audio or arbitrary recorder fields are forwarded. Segment speaker labels are preserved.

app.reanalyze('hosted', { cloudConsent: true }) requires a fresh UI confirmation. app.analysisDraft includes mode so hosted retries can request fresh permission. app.retryAnalysis({ cloudConsent: true }) reuses a hosted draft without transcribing again. Provider/quota failure retains the draft; failed reanalysis preserves the current meeting. Meeting records retain analysisMode hosted, analysisModel and analysisProvider groq. Switching methods clears previous provider provenance.

The production Node entry point server/index.mjs serves the built frontend and hosted API together. A static-only deployment is insufficient. The server refuses calls without both a configured key and the owner's Free-plan confirmation. That flag is an attestation rather than an API billing check. Request limits, privacy and production testing are documented in hosted-analysis.md. The [AWS Lambda entry point](../server/lambda.mjs) enforces tester access before forwarding requests to the app.
