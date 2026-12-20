# Local LLM testing with Ollama

The integration/prototype branch uses Ollama for local meeting summaries and extraction. It sends text, dates, participant names and transcript segments to the local app server, which calls Ollama at 127.0.0.1:11434. Audio is not sent to Ollama. For the hosted tester app, see the [Groq setup and data handling guide](hosted-analysis.md).

## Start the services

Install Ollama using the installer from https://ollama.com/download or Homebrew on macOS.

```sh
brew install ollama
ollama serve
```

Keep that terminal running. In another terminal, download the model once.

```sh
ollama pull qwen3:4b
```

The model is approximately 2.5 GB. It is stored in the user's Ollama model directory, outside the repository. Qwen3 4B was selected as a starting point for this 16 GB Apple Silicon Mac. Accuracy and speed must be evaluated on the target laptop.

From the repository, build and run the local production preview.

```sh
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Open http://127.0.0.1:4173. Close older app tabs and reopen the address after rebuilding so that the updated service worker can activate.

## Process a meeting

Open New Meeting, select Ollama LLM under Analysis method, and select Check Ollama. Prepare Whisper separately if its model is not cached. Record or upload audio, stop recording, then select Process meeting. The transcript is produced by Whisper. Ollama produces the summary, tasks, decisions and open questions.

For an existing saved meeting, open it from History and select Reanalyse with Ollama. Confirm that existing suggested items and task edits can be replaced. Reanalysis uses the saved transcript without retranscribing or needing the original recording. Review and save the new results. If analysis fails, the previous meeting and recording remain available.

Local rules remains an explicit alternative with limited extraction accuracy. The app never falls back to it silently when Ollama fails. The selected provider and model are recorded with the meeting. Supporting transcript quotes can be expanded under tasks.

## Behaviour and limits

The prompt prioritizes assignments and decisions over greetings and topics. JSON Schema constrains the response format. Server-side validation checks response fields, cited segments, supporting quotes, owner evidence and deadline phrases. Unsupported owner guesses are changed to unassigned. If an owner guess affects the summary, the summary is rebuilt from normalized tasks and decisions so the same unsupported assignment cannot remain there. Calendar dates and accountability scores are calculated in code. Quotes and structural checks cannot establish that every generated interpretation is correct. Always review results.

The local evaluation limit is 24,000 UTF-8 bytes for the serialized input, instructions and schema, 1,200 segments and a 180-second inference timeout. The conservative byte budget and 32,768-token context reserve space for the response, including for multilingual input. Oversized meetings fail clearly instead of being silently truncated. A larger context or chunked analysis is future work. Ollama is a separate local process and must remain running. No internet is required for inference after both models and app files are downloaded, but localhost services must stay available. Browser developer tools' Offline setting blocks localhost requests too and does not simulate simply disconnecting the laptop from the internet.

The API is provided by a Vite server plugin for local development and preview. Copying dist to static hosting does not supply this endpoint. A hosted backend must be implemented separately for the later AWS version. Visitors will need that hosted backend to avoid installing Ollama themselves.

## Verification

```sh
npm run lint
npm test
npm run build
PW_CHANNEL=chrome npm run test:browser
npm run test:ollama
```

The normal tests use fake provider responses for deterministic validation and interface checks. test:ollama calls the actual local model on five fictional transcripts. It checks names, distinct tasks, missing owners, dates, product durations and an open question. This small evaluation does not establish general accuracy, Hindi performance or physical microphone quality.

To evaluate another installed local model, set OLLAMA_MODEL when starting the app and when running test:ollama. The app rejects cloud model names. The server endpoint remains loopback-only. No transcript content is logged by the app server or written to an evaluation artifact by the normal app.

## Verified integration run

On the integration branch, lint and the production build passed, along with 165 Node tests and five Playwright browser tests. All five real Qwen3 4B evaluations passed with the final prompt. These short fictional cases completed in approximately one to seven seconds each after model loading.

A separate production-browser check processed synthetic English speech with real Whisper and real Ollama, produced one assigned task and one decision, saved the meeting, reopened it after reload and downloaded its PDF. The saved provider label and task owner were retained.

The provided Rahul/Neha transcript was also checked privately, without adding its full text or recording to the repository. It produced two assigned tasks and kept Rahul's deadline unspecified while applying next Monday to Neha's task. These checks establish performance on the evaluated inputs and do not guarantee correctness for all meetings. Physical microphone quality, natural Hindi/Hinglish accuracy and long meetings still require evaluation.

## Deadline review

An unsupported, ambiguous or unresolvable model deadline leaves that task's date blank and adds a deadline review note. This field-level uncertainty does not reject the entire meeting. Supporting quotes and source IDs still require valid evidence. Summaries are rebuilt from validated items when a proposed deadline is removed, with a visible reminder to review dates.

The note is saved with the task and clears when the reviewer explicitly edits its deadline. Once all flagged dates are reviewed, the summary reminder clears too. Regression checks cover the original failure, unsupported calendar-date reformats, saved notes and manual corrections. After this change, lint, build, 168 Node tests and five browser tests passed.

## Resilient model responses

Model output is checked item by item. Harmless punctuation changes are compared using word tokens that preserve numbers and negation. Source references are mapped back to the original transcript only when the quoted words provide a unique match, or valid cited segments disambiguate the match. Paraphrases, changed numbers and changed negation do not become verified quotes.

Unverified task suggestions keep their proposed descriptions for review, while unsupported owners and deadlines are cleared. These candidates remain outside accountability scores, reminders, dashboard totals and PDF action items until explicitly confirmed. The original evidence status remains recorded after human confirmation. Unverified decisions and questions appear separately as suggestions and are excluded from the main lists and PDFs. Invalid items and missing collections produce review notices. Summaries are rebuilt from verified items when needed so quarantined claims do not remain in the main summary.

The server accepts complete JSON inside a Markdown fence and makes at most one extra model attempt for an unreadable or truncated response, within the same inference time budget. Network and missing-model failures do not trigger repeated model calls. Input validation remains strict. Oversized inputs are never silently truncated.

If analysis still fails after successful transcription, the browser retains one transcribed draft and its recording in memory. Retry analysis uses that transcript without repeating speech recognition. Open transcript to save opens an explicitly unanalysed meeting that can be saved and reopened. It does not claim that the meeting had no tasks or open questions. Existing results remain untouched on failure. Save or close an unrelated dirty meeting before replacing it with a retained draft. Closing that older meeting preserves the separate draft. Discard retained transcript and clearing all data explicitly remove it. Browser reload, tab closure or a crash can still lose an unsaved in-memory draft, so save its text before leaving.

The current browser request sends reviewProtocol 1. Older open tabs cannot preserve the new evidence-review fields, so the server omits unverified candidates from their task list while retaining the warning summary. Save current results before refreshing to load the new review controls. No model inference, API request or storage operation uploads audio.

Verification includes malformed fields, placeholder strings, bad quotes, duplicated or incorrect source IDs, ambiguous repeated quotes, invalid JSON, truncated responses, missing models, draft recovery, retry without retranscription, preservation of previous edits, candidate confirmation, storage and PDF exclusions.

After response recovery, lint and the production build passed with 185 Node tests and eight browser tests. All five real-model fictional evaluations still passed. A separate production-browser run with real Whisper and Ollama also passed transcription, extraction, saving, reload, reopening and PDF export. This covers the tested recovery paths and does not guarantee every possible model output or interpretation.

## Older tabs and review filters

Older open tabs that cannot retain a failed-analysis draft receive an explicitly labelled transcript-only result when model output is unreadable or the model is unavailable. This lets the user save the transcript before refreshing. Input errors remain errors. Current clients keep the normal error and retained-draft workflow.

The task filters distinguish Active, Needs verification and Rejected. Unverified candidates are visible under Needs verification and leave that filter after confirmation. An empty Active filter no longer incorrectly reports that all tasks were rejected. Filter buttons wrap within their container.

After these compatibility and filter fixes, lint, build, 186 Node tests and eight browser tests passed. The extraction prompt and model configuration were unchanged from the successful live-model evaluations.
