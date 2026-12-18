# MeetMind shared contract

These names let the four members work independently. The base only renders the workspace heading and status. Feature placeholders throw or reject with an unavailable message until their owners implement them. Do not treat a placeholder as a successful action.

## Member 1 · Workspace

Keep the default export `Workspace({ app })` in `src/ui/Workspace.jsx`. Member 4 supplies the following through `src/App.jsx`.

| Input | Meaning |
| --- | --- |
| `app.meeting` | Current meeting or null |
| `app.audio` | Temporary audio Blob or null |
| `app.history` | List of saved meetings, initially empty |
| `app.busy`, `app.message` | Boolean processing state and visible status text |

| Action | Intended result after integration |
| --- | --- |
| `app.startRecording()` | Request recorder controls after user consent |
| `app.process(blob, details)` | Process a local file or recording with the supplied meeting details |
| `app.editTask(id, patch)` | Apply the changed fields to a task in the open meeting |
| `app.save()` | Save or update the open meeting |
| `app.open(id)`, `app.remove(id)` | Open or delete a saved meeting by meeting ID |
| `app.exportPDF()` | Request the current meeting minutes as a PDF |
| `app.clear()` | Close the current meeting without deleting saved history |

Meeting details contain `title`, `date` (local YYYY-MM-DD) and `participants` (an array of names). A meeting combines its unique `id`, those details, the transcription fields and the analysis fields.

## Member 2 · src/audio/index.js

- `startRecording()` resolves to controls named `pause`, `resume`, `stop` and `cancel`. Calling `stop()` resolves to a Blob. Cancelling discards the recording.
- `transcribeAudio(blob, onProgress)` sends status text to the callback and resolves to an object with `transcript`, `duration`, `language` and `segments`.
- Each segment has a unique numeric `id`, `start`, `end` and `text`. All recording times and durations use seconds. Zero is valid.

## Member 3 · src/intelligence/index.js

- `analyzeMeeting(meeting)` takes the meeting details and transcription. It returns `summary` (text), `tasks`, `decisions`, `questions` (arrays) and `accountabilityScore`.
- Each task has `id`, `description`, `owner`, `deadline`, `status`, `segmentId` and `timestamp`. Use null for a missing owner or deadline. Deadlines use local YYYY-MM-DD. Initial task status is `pending`, completed status is `done`.
- Decisions and questions contain `text`, `segmentId` and `timestamp`. Use the original segment ID and start time for evidence.
- `calculateScore(tasks)` returns a whole percentage of filled owner and deadline fields or null for no tasks. Both analysis exports are synchronous.

## Member 4 · src/system/index.js and src/App.jsx

- `saveMeeting(meeting)`, `listMeetings()` and `deleteMeeting(id)` are asynchronous. Store tasks inside each meeting. Saving an existing ID updates that meeting.
- `exportMeeting(meeting)` is the intended PDF export entry point.
- Keep raw audio in memory only. Closing a meeting releases audio. Saved text and timestamps should remain usable without playback. Do not send meeting data to cloud services.

The base includes dependencies for local transcription, date parsing and browser storage. No model assets, meeting content or remote integrations are included.
