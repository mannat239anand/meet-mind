# MeetMind

MeetMind is a browser-based meeting assistant. The integration prototype records or uploads audio, transcribes it locally with Whisper, uses hosted Groq or local Ollama analysis to extract meeting summaries, tasks, decisions and open questions, and saves reviewed minutes and PDFs in this browser. It contains no AWS resources.

## Run locally

Use Node.js 24 LTS and npm. Run these commands in the folder containing package.json.

```sh
npm ci
npm run dev
```

Start Ollama and download its model using [the Ollama setup guide](docs/ollama.md), then open the Local URL printed by Vite. Create a meeting, enter its details, upload audio or record with participant consent, stop recording, then select Process meeting. Review and edit the results before saving. Live captions are deferred. The model defaults to Whisper Base with automatic language selection. Speaker identification is unavailable, so first-person tasks may need manual ownership.

## Hosted LLM without visitor API keys

The owner can configure Groq Free on the backend, then run `npm run build:hosted`, `npm run check:client-secrets` and `npm start`. Open http://127.0.0.1:4173, check hosted analysis and give permission to send meeting text before processing. Visitors do not need Ollama or their own key. This localhost server is not publicly deployed.

Follow [hosted setup, free limits, data handling and verification](docs/hosted-analysis.md). Keep the owner's organization on Free. The flag confirms that choice but cannot verify billing. There is no paid fallback. Audio transcription stays local; hosted analysis needs internet and sends transcript text to Groq only after permission.

## Verify a change

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

The last command runs browser checks against development and production servers on ports 5191 and 4191, plus disposable previews. One preview tests the real interface, controller and analysis with synthetic transcription. Another checks large archives with synthetic modules. These automated tests do not download Whisper or use a physical microphone. When Chrome is already installed, macOS and Linux users can skip the Chromium download and use `PW_CHANNEL=chrome npm run test:browser`. Tests use fictional meetings and disposable browser profiles.

To check offline startup, run `npm run preview` after building. Visit the root URL while online and wait for the service worker to activate. Turn on offline mode in browser developer tools, then reload the same URL. The static shell and PDF libraries should load. Development mode does not install this worker. Close existing preview tabs to let a newer build activate.

To prepare offline transcription, open New Meeting and select Prepare offline transcription while online. Wait for Model and runtime ready for offline use. This downloads approximately 107 MB on first use. Check model readiness refreshes the cache status. Reuse the same browser profile and app address.

Test the production app using the following commands.

```sh
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Open http://127.0.0.1:4173. Prepare the model, disconnect, reload and process a different clip. The development server does not verify production offline startup. Browser storage can be cleared or evicted, so check readiness again before presenting. English, Hindi and mixed-language accuracy depend on recording quality. Review all extracted fields.

See the [architecture and offline demo](docs/offline-demo.md) for the browser data flow, test procedure and remaining integration checks.

## Working together

| Member | Branch | Files |
| --- | --- | --- |
| 1 · Interface | `feature/frontend` | `src/ui/` |
| 2 · Audio | `feature/audio-ai` | `src/audio/` |
| 3 · Analysis | `feature/nlp-engine` | `src/intelligence/` |
| 4 · Integration | `feature/aws-database` | `src/App.jsx`, `src/system/`, shared dependencies, build and CI |

Read [the shared contract](docs/contract.md) before connecting features. Target `develop` for integration. The checks workflow runs on integration, feature and fix branch pushes and pull requests into develop or main.

## Local data and recovery

A successful save writes the meeting and current PDF together in IndexedDB. Saving again replaces that meeting's previous PDF. Exporting downloads a separate file. Raw audio stays in memory until the meeting closes. No meeting data goes into the static asset cache.

History belongs to the exact site and browser profile. Development and preview use different ports and have independent histories. Clearing site data, using a temporary profile or running out of device storage can affect local records. Download important minutes before clearing browser data. Deleting a meeting does not remove copies already downloaded. Use a trusted browser profile. Browser storage is not an encrypted vault.

Keep private recordings, transcripts, exports and credentials out of Git, tests and coding assistants.

The local integration branch is `integration/prototype`. See [integration sources and verification](docs/integration.md) for the exact PR revisions and remaining demo checks.

For local LLM setup, reanalysis of saved transcripts and live accuracy evaluations, read [Local LLM testing with Ollama](docs/ollama.md). AWS hosted analysis remains deferred. The optional Groq Free integration is documented [here](docs/hosted-analysis.md).

For the tester release on AWS Lambda, see [deployment and access settings](deploy/README.md).
