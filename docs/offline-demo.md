# MeetMind offline demo

The browser can review, save, reopen, export and delete a synthetic meeting offline. This test uses the real application controller, storage, service worker and PDF renderer. It substitutes the interface, recording and analysis modules in a temporary build. The regular build never imports the test workspace.

## Where data goes

```mermaid
flowchart LR
  subgraph Device["Browser on the user's device"]
    Mic["Recording or file"] --> Audio["Local transcription"]
    Audio -->|Transcript after recording stops| UI["Workspace"]
    Audio -->|Final text and timestamps| Analysis["Meeting analysis"]
    Analysis -->|Suggested tasks and decisions| UI
    UI -->|Review edits| Controller["Meeting controller"]
    Controller -->|Save| DB[("IndexedDB holds text and PDF")]
    DB -->|Reopen| UI
    Controller -->|Export| Download["Downloaded PDF"]
    Worker["Service worker"] --> Cache["App files, fonts and PDF tools"]
  end
```

The integration branch includes the real interface, recorder and analysis. Live captions are deferred. The controller keeps the processed audio in memory until the meeting closes or another replaces it. Analysis receives normalized text, timing and meeting details.

Saved text includes the full transcript. The archived PDF omits it by default. Deleting the meeting removes the record and archive together. A downloaded PDF remains on disk. Anyone with access to the same browser profile may be able to read stored meetings.

## Reproduce the demo

Follow the [setup in the README](../README.md#run-locally) and install Playwright Chromium once. From the repository root on macOS or Linux, run the following commands.

```sh
npm run build
SAVE_LONG_PDF="$HOME/Downloads/MeetMind-synthetic.pdf" npm run test:browser
```

Use a new output name if that file already exists. For installed Chrome, add `PW_CHANNEL=chrome` before `SAVE_LONG_PDF`. All input is fictional. The browser first loads the app from localhost. Playwright then switches the browser offline, reloads it and runs the meeting workflow.

1. Check that the browser tests pass. The console reports the word count and PDF page counts.
2. Open the exported PDF. The first task names Asha and is confirmed but still pending. The task table continues with repeated column headings.
3. Find the unresolved budget question and the last transcript entry at 59:50. In the reference Chrome run, 7,560 words, 360 segments, 45 tasks and 15 decisions produced four pages of minutes or 23 pages with the transcript. Pagination can change with fonts and content.
4. Explain that the test reopened the saved meeting after a reload, found the owner and PDF, then deleted the record and archive. It also checked the static cache list, requests and WebSockets. The separate shell test exercises the normal production build.

## Before claiming real offline transcription

Use the [shared contract](contract.md) to connect the team branches. Repeat these checks in a fresh browser profile on the integrated build.

- **Member 1** connects the workspace controls. Verify an edit, a rejected task, an unsaved change warning, reopening a meeting and downloading its PDF.
- **Member 2** connects recording and model loading. Verify denied microphone access, pause, resume, cancellation and stopped microphone tracks. Cache the model and runtime files. Disconnect, reload and transcribe a new consented clip.
- **Member 3** connects analysis. Compare the output with a known decision, owner, deadline and open question in the clip. Check that missing owners stay unassigned and evidence timestamps match.
- **Member 4** runs the normal checks, then repeats the recording flow offline and online with the browser Network panel open. Check for unexpected transfers during processing and after reconnection. Verify the archive on reload, then remove the test data. Check the real workflow separately from the synthetic tests.

## Prepare the actual demo laptop

1. Use the integrated production build containing the real frontend, audio and analysis modules. Run `npm run build`, then `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`. Open `http://127.0.0.1:4173` in the browser profile you will use for the demo. Keep the preview server running. The Vite development server does not verify the production service worker.
2. Connect to the internet for the first load. Member 2 estimates approximately 107 MB for the model download. Allow additional time and bandwidth for application and runtime files. Confirm the final download size with Member 2 if the model changes.
3. Open New Meeting and select Prepare offline transcription. Wait for Model and runtime ready for offline use. This exercises model and runtime loading without a recording. Use Check model readiness to inspect the current cache again. Merely opening the home screen does not prove that transcription is ready offline.
4. Keep the same browser profile, app address and port. Do not clear site data or caches between preparation and the demo. A different origin or browser profile needs its own preparation. Browser storage can be cleared or evicted, so repeat the offline check shortly before presenting.
5. Disconnect the laptop from the internet, reload the app at the same address, and process a different short clip that was not used during preloading. Verify that a new transcript and meeting results appear. Check that recording also works with the physical microphone and participant consent. Record any language or accuracy limitations.
6. Save the meeting, reload, reopen it from History and download its PDF while still offline. Check that the transcript, decisions, tasks and open questions belong to the new clip.
7. Reconnect after the checks. If any step fails, capture the browser error and identify whether app loading, model loading, recording, transcription or storage failed. Resolve that failure and repeat the affected offline workflow before the demo.

### Cache ownership

Member 2 uses `transformers-cache` for transcription assets. Preserve this cache during service worker updates and application cache cleanup. The current service worker only deletes obsolete caches whose names start with `meetmind-shell-`, so it already preserves `transformers-cache`. Keep cleanup restricted to that application prefix. Verify all required model and runtime resources through the offline transcription check rather than relying on the presence of a cache name alone.

### Readiness and responsibility

Member 2 confirms how preloading is triggered and how successful completion or a download failure is shown. Member 4 verifies the production app on the actual demo laptop. A passing synthetic archive test does not establish real offline transcription. An isolated combined-build test does not replace the final laptop check after integration.
