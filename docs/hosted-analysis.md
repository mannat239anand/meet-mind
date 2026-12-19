# Hosted analysis with Groq Free

The integration prototype supports Groq's Free plan using the fixed openai/gpt-oss-120b model. The app owner supplies one server-side credential. Visitors need neither an API key nor Ollama. Bedrock is deferred because inference is a paid AWS service. No AWS resources or public deployment were created for this integration.

## Configure locally

Use Node.js 24 and run commands from the repository root. Copy .env.example to .env.server.local if the latter does not already exist. Keep an existing private file and its values. Set GROQ_API_KEY to the owner's Groq key and GROQ_FREE_PLAN_CONFIRMED=true only after checking that the organization is on Free in the console. Keep that file out of Git and never prefix a secret with VITE_. Restart the backend after changing server settings.

The confirmation flag is the owner's attestation. The API does not verify the organization's billing plan. Keep the organization on Free and do not upgrade or enable paid billing. Software request caps cannot guarantee zero charges if the owner later switches the account to a paid plan. See [Groq billing](https://console.groq.com/docs/billing-faqs).

Run the production-style app locally with these commands.

```sh
npm ci
npm run build:hosted
npm run check:client-secrets
npm start
```

Open http://127.0.0.1:4173. The hosted build defaults to Groq and disables the local Ollama option. The Node backend serves both dist and the same-origin API. Publishing only the static dist directory will not provide hosted analysis. This local address is not a public share link.

For development, npm run dev also exposes the hosted endpoints, although the ordinary development/default build retains Ollama as its initial selection. Select Hosted LLM manually in that case. Plain npm run preview is a local test server, not the production backend. The standalone backend disables Ollama routes unless LOCAL_OLLAMA_ENABLED=true. That flag is only for optional local compatibility and is unnecessary for visitors.

## Test as a user

1. Save any existing unsaved meeting before refreshing. Close older app tabs if their service worker keeps the previous interface active.
2. Create a meeting, fill in its title, date and participant names, and choose Hosted LLM.
3. Select Check hosted analysis. This checks configuration, not the correctness of the API key or account billing status. The actual analysis request verifies provider access.
4. Read and tick the permission checkbox. Meeting title, date, participant names and transcript segments, including optional speaker labels and timestamps, will go to Groq. Audio stays in the browser.
5. Upload an audio clip or record with everyone's permission, stop, then select Process meeting. Whisper transcription runs locally. Its first model/runtime download is approximately 107 MB and needs internet.
6. Review the summary, task descriptions, owners, deadlines, decisions, open questions and supporting transcript. Correct or reject suggestions. Save, reload, reopen History and download the PDF.
7. Existing saved transcripts can use Reanalyse with hosted LLM. Confirm sending text and replacing suggestions. Reanalysis preserves existing results if it fails and only updates history when saved.
8. If the provider is unavailable or its allowance is exhausted, the transcript remains in memory. Retry analysis requires fresh permission and skips Whisper. Alternatively open the retained transcript and save it without analysis. Save before closing or refreshing because an unsaved draft is not durable.

Hosted analysis requires internet. Preloaded Whisper, local rules, history and PDF export remain available offline. The app never switches analysis methods automatically. Unknown speakers remain unassigned. The LLM improves extraction but cannot guarantee accuracy or fix words missing from the transcript.

## Free allowance and failure behaviour

Groq's documented Free limits for this model are currently 10 requests/minute, 100 requests/day, 8,000 tokens/minute and 200,000 tokens/day. Limits are shared by the organization, may change and may differ in the account. Check the [current limits](https://console.groq.com/docs/rate-limits) in the console. The provider enforces the actual allowance.

The app additionally allows one active hosted analysis and caps upstream attempts at eight/minute and fifty/day per backend process. Malformed-output retries count too. Counters live in memory and reset on restart, so these are prototype limits rather than persistent or distributed abuse protection. A missing/cross-site Origin is not authentication. A public launch needs an explicit access policy; do not treat the same-origin check as restricting callers to friends.

Quota responses return a wait hint and impose a server cooldown. Production does not automatically retry quota errors. Billing-required responses stop further calls until the owner reviews configuration and restarts. No alternate model, provider, AWS service, paid upgrade or paid fallback is invoked. Authentication and network errors are redacted. Malformed or truncated model output receives at most one retry within a shared two-minute budget. Existing evidence, owner and deadline checks apply to hosted output.

The prototype accepts short recordings within a 24 KB UTF-8 input budget including schema and instructions, and at most 1,200 segments. It does not yet split long meetings into batches. Provider throttling can occur even below the request cap because token allowances are separate.

## Data handling

The permission prompt applies to each new meeting and each explicit hosted reanalysis/retry. Only normalized meeting details and transcript segments go to Groq. Neither raw audio nor the owner's API key is sent to the frontend. Meetings and PDFs remain in this browser's IndexedDB after saving. The server does not intentionally persist transcript bodies or log credentials.

Groq's [data policy](https://console.groq.com/docs/your-data) describes default inference retention and exceptions for reliability and abuse investigations. Zero Data Retention is an account setting; this project has not enabled or verified it. The cloud mode is different from processing all text locally. Check the provider policy before sending sensitive meetings.

## Developer checks

```sh
npm run lint
npm test
npm run build
npm run check:client-secrets
PW_CHANNEL=chrome npm run test:browser
npm run build:hosted
npm run check:client-secrets
```

npm run test:hosted is an explicit optional live evaluation. It sends five fictional transcripts to the configured Free account, with paced requests and at most one evaluation-only retry after a short quota cooldown. Standard unit/browser tests use fake provider transports and do not consume Groq allowance. The normal browser suite uses synthetic transcription in an isolated build. A separate manual production check is needed for real Whisper and real hosted analysis.

Never commit .env.server.local, recordings, exported PDFs or credentials. The secret scan checks the built text artifacts for the configured key. The standalone server serves only dist and rejects hidden paths and symlinks outside that root. Future hosting must supply the server key as a backend secret and serve the app over HTTPS for microphone access. No hosting service or deployment has been selected or invoked here.
