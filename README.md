# MeetMind

React and Vite base project for the four-person meeting assistant team.

## Run locally

Use Node.js 24 LTS and npm. From the directory containing package.json, run

```sh
npm ci
npm run dev
```

Open the Local URL printed by Vite. The page should show **MeetMind** and a base project status. Press Ctrl+C to stop the server.

- `npm run lint` checks the source files.
- `npm run build` creates the production files under `dist/`.
- `npm run preview` serves the most recent production build locally.

## File ownership

| Member | Area | Files |
| --- | --- | --- |
| 1 | Screens and controls | `src/ui/` |
| 2 | Audio and transcription | `src/audio/` |
| 3 | Meeting analysis | `src/intelligence/` |
| 4 | Shared setup and integration | `src/App.jsx`, `src/system/`, dependencies and configuration |

Read [the shared contract](docs/contract.md) before adding features. Coordinate shared package changes with Member 4 and keep the lockfile in sync.

This version only loads the workspace shell. The other functions are placeholders. No meeting feature, model download, AWS service or API key is required to start it.

Keep recordings, transcripts, exports, private meeting details and credentials out of Git. Check `git status` before committing.
