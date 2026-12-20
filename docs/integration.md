# Prototype integration

The four member branches below are included in the [integration merge](https://github.com/mannat239anand/meet-mind/pull/6) and the [first release to main](https://github.com/mannat239anand/meet-mind/pull/7). The deployed AWS tester release passed a fresh-browser check from sign-in through transcription, analysis, saving, reload and PDF export. The milestones below record earlier stages of the prototype. See the [tester deployment guide](../deploy/README.md) for the current setup.

| Source | Revision | Files integrated |
| --- | --- | --- |
| PR #1, Member 4, feature/aws-database | 7999b83290d0306b6dfa6f1fc63204500fd9b99d | Existing branch base, controller, storage, PDF, offline shell and checks |
| PR #4, Member 1, feature/frontend | 82121b696fe20ea8aa70b9e1556ceea5e207a6cf | src/ui |
| PR #5, Member 2, feature/audio-ai | 1356e4c2f6bb2d7a56e679715166ba331182d8ed | src/audio |
| PR #3, Member 3, feature/nlp-engine | 9d04db718595f94fa4b062a7e61afb8e12267da8 | src/intelligence |

## Prototype behaviour

Record or upload audio, stop recording, transcribe locally, review the analysis, edit or confirm tasks, then save or export minutes. Previous meetings and PDFs belong to this browser profile and app origin. Live captions are deferred.

Integration connects Base model preparation and readiness to the interface and controller. The unsaved navigation handler bypasses stale React state after a successful save or discard, so the confirmation closes and navigation completes. The application service worker preserves transformers-cache.

## Verification

The automated browser suite checks the real interface, controller, analysis and storage with explicitly synthetic transcription. It covers model control wiring, offline reload, speaker preservation, task review, Save/Discard/Cancel, fresh form inputs, opening the active meeting, and archived PDF download. Separate tests cover large offline exports and storage rollback.

Verified locally on the integrated production build in Chrome.

- Lint and production build passed.
- 157 Node tests and four Playwright browser tests passed.
- Actual Whisper Base preparation completed and reported model/runtime readiness.
- A synthetic English audio file was transcribed online. After network access was disabled and the page reloaded, a different synthetic English file was transcribed successfully.
- The real transcript was saved offline, reopened after reload, and downloaded as a PDF. Its extracted PDF text contained the new clip's decision and task.
- Simulated microphone start, pause, resume, cancellation and stop passed. This does not verify the laptop's physical microphone or natural speech accuracy.

The release build includes the real audio module. The synthetic audio module exists only in a disposable test build.

## Remaining demo checks

Repeat the production flow on the demo laptop after integration. Check actual microphone permission and capture, natural English and Hindi recordings, transcription accuracy, and a fresh offline recording after model preloading. Verify extracted owners and deadlines manually. Automatic speaker identification is unavailable and unknown owners remain unassigned. Rules can miss implicit tasks and decisions.

The approximate initial Base model and runtime download is 107 MB. Large runtime and PDF chunks are expected in this local-processing prototype.

## Local Ollama extension

Ollama analysis is integrated through a local server endpoint for testing. The default model is Qwen3 4B. The interface offers explicit Ollama and local-rules modes, model readiness, supporting task quotes and reanalysis of saved transcripts. Named owner guesses without evidence are removed from tasks and guarded in summaries. Decision-only statements should not create duplicate tasks.

Lint, build, 165 Node tests and five browser tests passed. Five live-model fictional evaluations passed. A production-browser run with real Whisper and Ollama verified saving, reloading and PDF export. See [local Ollama setup and validation](ollama.md). Hosted AWS analysis remains deferred.

## Response recovery and transcript preservation

The integration now treats individual model-output faults as review issues. Valid results survive invalid quotes, source IDs, owners, dates, descriptions and collection fields. Exact transcript matching can repair source references, while ambiguous or paraphrased evidence stays unverified. Unverified task candidates require human confirmation before inclusion in scores, reminders, totals or PDF action items. Unverified decision and question suggestions remain separate from the main lists.

Malformed or truncated model responses get one bounded retry. Total analysis failure retains a transcribed draft in browser memory for retry without retranscription or saving as an explicitly unanalysed meeting. Failed replacement and reanalysis preserve existing results. Retained drafts survive closing an unrelated meeting and can be explicitly discarded. Browser refresh or closure can still lose unsaved drafts.

Verification passed with 185 Node tests, eight browser tests, five live-model evaluations and the real Whisper/Ollama browser workflow through save, reload and PDF download. No merge or deployment was performed.

## Compatibility follow-up

Older open tabs can save an explicitly unanalysed transcript when Ollama is unavailable or returns unreadable output. Current clients retain the retryable draft workflow. Needs verification is a separate task filter, with correct empty-state text and wrapping controls. Lint, build, 186 Node tests and eight browser tests passed after these changes.

## Hosted Free-plan analysis

Groq Free analysis uses the fixed openai/gpt-oss-120b model through a server-only credential. The hosted production build defaults to this method and disables the local Ollama choice. The Node backend serves the built client and hosted API together. Visitors do not supply keys or install an LLM. No AWS call, GitHub push, merge or deployment was performed for this extension.

Explicit permission is required before sending normalized meeting details and transcript segments. Raw audio remains in the browser. Hosted retries request permission again and reuse the retained transcript. Quota failures preserve the draft. The backend stops at shared limits without a paid provider or automatic quota retry. Its Free-plan flag is an owner attestation, not programmatic billing verification. See [hosted configuration and limits](hosted-analysis.md).

Verified locally on the final implementation.

- Lint, ordinary and hosted production builds, and the configured-key browser-artifact scan passed.
- 197 Node tests and ten Playwright browser tests passed. These use fictional provider responses or synthetic transcription and do not consume hosted allowance.
- Five live hosted fictional extraction evaluations passed with GPT-OSS 120B, covering embedded assignments, separate dates, unknown speakers, product durations, missing deadlines and open questions.
- Five optional live Ollama evaluations also passed after the shared prompt changes.
- A disposable Chrome profile processed a synthetic English audio file using real Whisper and real Groq Free analysis. It verified the named owner, resolved deadline, saved history, reload, reopening and archived PDF download.
- The running server reported the final model and configured Free-plan flag. Requests for .env.server.local and server source returned 404.

These checks do not guarantee extraction accuracy for arbitrary meetings. Natural microphone input, Hindi or mixed-language recordings, long meetings, multiple remote users and a public deployment remain unverified. Short recordings must fit the documented prototype input budget. Shared Free allowances can make analysis temporarily unavailable. Keep the Groq organization on Free and review every generated item before saving.
