# MeetMind

MeetMind is a browser-based meeting assistant. This branch provides local meeting storage, PDF minutes, task and decision data, the integration controller and an offline production shell. It contains no AWS resources.

## Run locally

Use Node.js 24 LTS and npm. Run these commands in the folder containing package.json.

```sh
npm ci
npm run dev
```

Open the Local URL printed by Vite. The initial workspace on this branch only shows a heading and status. The interactive screens, recorder, transcription and analysis are separate team modules. Those controls will work once the team changes are integrated.

## Verify a change

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The last command runs browser checks against development and production servers on ports 5191 and 4191, plus a disposable local preview with synthetic meeting inputs. When Chrome is already installed, macOS and Linux users can skip the Chromium download and use `PW_CHANNEL=chrome npm run test:browser`. Tests use fictional meetings and disposable browser profiles.

To check offline startup, run `npm run preview` after building. Visit the root URL while online and wait for the service worker to activate. Turn on offline mode in browser developer tools, then reload the same URL. The static shell and PDF libraries should load. Development mode does not install this worker. Close existing preview tabs to let a newer build activate.

Speech models are separate downloads. Verify transcription offline only after the audio team integrates and tests its model cache.

See the [architecture and offline demo](docs/offline-demo.md) for the browser data flow, test procedure and remaining integration checks.

## Working together

| Member | Branch | Files |
| --- | --- | --- |
| 1 · Interface | `feature/frontend` | `src/ui/` |
| 2 · Audio | `feature/audio-ai` | `src/audio/` |
| 3 · Analysis | `feature/nlp-engine` | `src/intelligence/` |
| 4 · Integration | `feature/aws-database` | `src/App.jsx`, `src/system/`, shared dependencies, build and CI |

Read [the shared contract](docs/contract.md) before connecting features. Target `develop` for integration. The checks workflow runs on feature and fix branch pushes and pull requests into develop or main.

## Local data and recovery

A successful save writes the meeting and current PDF together in IndexedDB. Saving again replaces that meeting's previous PDF. Exporting downloads a separate file. Raw audio stays in memory until the meeting closes. No meeting data goes into the static asset cache.

History belongs to the exact site and browser profile. Development and preview use different ports and have independent histories. Clearing site data, using a temporary profile or running out of device storage can affect local records. Download important minutes before clearing browser data. Deleting a meeting does not remove copies already downloaded. Use a trusted browser profile. Browser storage is not an encrypted vault.

Keep private recordings, transcripts, exports and credentials out of Git, tests and coding assistants.
