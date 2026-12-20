<div align="center">

<img src="public/meetmind-logo.svg" width="64" height="64" alt="">

# MeetMind

Record a meeting, find out who agreed to do what, and check each assignment against the transcript before sharing the minutes.

**[Open the tester app](https://6hpnpy3fkg5a6hek2vbw5vmznm0rdcwf.lambda-url.ap-southeast-2.on.aws/)** · [Run locally](#run-locally) · [Deployment guide](deploy/README.md)

[![MeetMind checks](https://github.com/mannat239anand/meet-mind/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mannat239anand/meet-mind/actions/workflows/ci.yml)

</div>

![MeetMind's review screen for a fictional website launch meeting, with the summary, tasks and timestamped transcript](docs/images/meeting-review.png)

## Try it with a short meeting

1. **Sign in** to the tester app with the password shared by the organizer. The hosted demo uses the organizer’s Groq account.
2. **Open New Meeting.** Enter a title, the meeting date and participant names. Upload a clip or record with everyone’s permission. Transcription starts after you stop recording and select **Process meeting**. Allow about 107 MB for the first speech model and runtime download.
3. **Choose how to analyze it.** For hosted analysis, give permission to send the meeting details and transcript to Groq. Audio stays in the browser.
4. **Check the results.** Read the summary, decisions and open questions. Follow a task’s source timestamp, check its owner and deadline, then edit, confirm or reject it. An unidentified speaker’s “I’ll do it” may need a manual owner.
5. **Save the meeting.** Reopen it in **History** to review tasks or download the archived PDF. History belongs to that browser profile and site address. Download any minutes you need to keep or share.

## Choose an analysis mode

| Mode | Where the transcript is analyzed | When to use it |
| --- | --- | --- |
| **Hosted LLM** | The AWS Lambda backend sends text to Groq’s GPT-OSS 120B after consent. | Use the shared tester app with internet access. All testers share the organization’s Free allowance. |
| **Ollama** | A local Node server calls the model installed on your computer. | Run LLM analysis locally with the [Ollama setup guide](docs/ollama.md). |
| **Local rules** | JavaScript in the browser extracts explicit assignments, decisions and questions. | Use a preloaded browser offline. Review implicit assignments and ambiguous dates carefully. |

Whisper transcribes on the device in all three modes. For offline use, open the production app while online and select **Prepare offline transcription** before disconnecting. The hosted prototype is designed for short meetings. If hosted analysis fails after transcription, you can retry with the retained text or save the transcript before closing the tab. [Offline demo](docs/offline-demo.md) · [Hosted limits and data handling](docs/hosted-analysis.md)

## Run locally

Install **Node.js 24** and npm. From a terminal, run:

~~~sh
git clone https://github.com/mannat239anand/meet-mind.git
cd meet-mind
npm ci
npm run dev
~~~

Open the local address printed by Vite. Choose **Local rules** for a first run using only the speech model download. For a production build using the hosted LLM, follow the [server credential setup](docs/hosted-analysis.md), then run:

~~~sh
npm run build:hosted
npm run check:client-secrets
npm start
~~~

Open <http://127.0.0.1:4173>. Keep the Groq key in the server environment. The deployed version serves the app and analysis API together through a password-protected AWS Lambda HTTPS endpoint in Sydney. [Tester deployment guide](deploy/README.md)

## Develop and verify

| Area | Source |
| --- | --- |
| Meeting workspace, recording controls and task review | [src/ui](src/ui) |
| Microphone capture, Whisper and offline model preparation | [src/audio](src/audio) |
| Task, owner and deadline extraction | [src/intelligence](src/intelligence) |
| Meeting lifecycle, local archive and PDF export | [src/system](src/system) |
| Hosted analysis, evidence validation and tester access | [server](server) · [deploy](deploy) |

The team combines feature work on `integration/prototype`, reviews it through `develop`, and releases it on `main`. See the [shared interfaces](docs/contract.md) and [integration history](docs/integration.md).

~~~sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:browser
npm run build:hosted
npm run check:client-secrets
~~~

The browser suite uses fictional meetings and disposable profiles. With Chrome already installed on macOS or Linux, use `PW_CHANNEL=chrome npm run test:browser` to run it there.
