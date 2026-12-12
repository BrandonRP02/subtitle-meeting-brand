<div align="center">

<img src="assets/logo.svg" width="96" alt="Subtitle Copilot logo" />

# Subtitle Copilot

**A meeting copilot for Windows: live Spanish and English captions, reply suggestions in under a second, and summaries that remember what was left open from one call to the next.**

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?logo=windows&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Whisper](https://img.shields.io/badge/whisper.cpp-CUDA-76B900?logo=nvidia&logoColor=white)
![Gemini](https://img.shields.io/badge/Google%20Gemini-API-4285F4?logo=google&logoColor=white)
![Ollama](https://img.shields.io/badge/Ollama-local%20fallback-000000)
![MIT License](https://img.shields.io/badge/license-MIT-green)
[![CI](https://github.com/BrandonRP02/subtitle-meeting-brand/actions/workflows/ci.yml/badge.svg)](https://github.com/BrandonRP02/subtitle-meeting-brand/actions/workflows/ci.yml)
[![Download](https://img.shields.io/github/v/release/BrandonRP02/subtitle-meeting-brand?label=download)](https://github.com/BrandonRP02/subtitle-meeting-brand/releases/latest)

</div>

<p align="center">
  <img src="docs/img/live.png" alt="Live screen: captions labeled with each participant's name, a Spanish sentence translated into English, and two reply suggestions" width="900" />
</p>

## What is it?

A desktop app in the spirit of Fireflies, but it **runs as a native Windows app** and adds a **real-time copilot**:

1. It **listens** to the call audio (Zoom, Meet, Teams, Discord… anything playing on your PC) and to your microphone.
2. It **transcribes** live on your own GPU with Whisper: your voice never leaves your machine.
3. It **tells participants apart** by their voice (Person 1, Person 2… which you can rename) and can **translate live** what they say.
4. When someone finishes speaking, it **offers two replies** that fit the meeting topic, so you can read one out loud.
5. When the call ends, it **summarizes the meeting** and keeps a **memory for the next call**: what is still pending, what to prepare and what to improve. The next meeting on the same topic starts with that context, and you can **ask all your meetings** questions ("what did I promise Juan about the budget?").

> The interface is in **English** by default and can be switched to **Spanish** in Settings. Captions, translation and reply suggestions work in both languages.

## Screenshots

| Mini mode (always on top) | Meetings: participants, export and cross-session memory |
|:---:|:---:|
| <img src="docs/img/mini.png" alt="Mini mode with a translated caption and suggestions" width="300" /> | <img src="docs/img/meetings.png" alt="Meeting detail: export to Markdown, PDF, email or Notion, participant names and a summary that follows up on earlier sessions" width="560" /> |

| Ask your meetings | Before you start: calendar and first run |
|:---:|:---:|
| <img src="docs/img/ask.png" alt="Answer to «What did I promise Laura about the demo?» citing the meetings it came from" width="430" /> | <img src="docs/img/start.png" alt="Upcoming calendar meeting and the speech engine downloading on first run" width="430" /> |

<p align="center">
  <img src="docs/img/settings.png" alt="Settings: interface language, AI provider and model, encrypted API key and privacy notice" width="760" />
</p>

> The screenshots use demo content and a demo background.

## Features

### Transcription
- **Live ES/EN captions** with `whisper.cpp` (`large-v3-turbo`) on an NVIDIA GPU (CUDA), falling back to the CPU automatically.
- **Two separate sources:** system audio ("Other person", captured through WASAPI loopback) and your microphone ("You").
- **Two-layer voice detection:** energy with hysteresis and an adaptive noise floor in the app, plus Silero VAD in the engine. No "hallucinations" on silence.
- **Echo filter:** if your speakers are on and the microphone picks up the other person, it is not duplicated as "You".
- **Automatic language detection** with correction: detected per utterance and per source; if it is not ES/EN, the utterance is retried with the last valid language.
- **Meeting vocabulary:** proper nouns from the glossary are passed to Whisper, and their misspelled variants (`anti-gravity` → `Antigravity`) are fixed automatically.
- **Each participant on their own:** a local voiceprint (MFCC + pitch, no models or GPU) groups the other side's sentences into **Person 1, Person 2…**, each with its own color. Name them with one click and that name is used in the captions, the suggestions, the summary and search.
- **Live translation** ES↔EN under each sentence (also in the overlay), batching several sentences per request to save quota.

### Reply copilot
- **Two suggestions**, a direct one and an alternative, in the other person's language, that **answer what was asked**.
- **About 0.7 s** from caption to suggestion with `gemini-3.5-flash-lite`, streamed (depends on how loaded Google's service is).
- **Live meeting brief:** topic, context, glossary and open items, updated in the background so replies **stay on topic**.
- **Optional topic** before you start, for example "Antigravity, programming with AI agents".
- **Suggestions don't vanish** while the other person keeps talking: they are dimmed. They are only cleared **once you finish reading the last word**.
- **With several participants**, the suggestion replies to whoever asked the question (a turn ends when the voice changes).
- **Shortcuts:** `Ctrl+Alt+1` / `Ctrl+Alt+2` copy a suggestion from any app (Zoom, Meet, Teams…) during the meeting; `Ctrl+1` / `Ctrl+2` inside the window.

### Summaries with cross-session memory
- **Automatic summary** when the call ends: summary, key points, decisions, tasks, **follow-up on earlier sessions**, **for the next call** and **how to improve next time**.
- **Structured memory** of open items, preparation, lessons and keywords, used in the next related meeting (same topic or glossary), both **live** and in its summary.
- **Ask your meetings:** keyword search (BM25 with word stems, over transcripts, translations, summaries and memory) and AI answers that **cite the meeting** each fact comes from. When there are no exact matches (another language, synonyms), the AI reads the recent summaries instead.
- **Export** any meeting to **Markdown**, **PDF**, **email** (a draft addressed to the calendar attendees) or **Notion** (with your own integration).

### Calendar
- Connect **Google Calendar or Outlook** by pasting its **private iCal link** (no accounts or OAuth permissions; stored encrypted).
- The **Live** screen shows your next meeting and uses it as the **topic** with one click (or on its own, if you start without a topic); its **attendees** are saved for the summary and the email.
- **Windows notification** a few minutes before, with **what was left pending** from earlier meetings on the same topic.
- Handles time zones (including the Windows zone names Outlook uses) and recurring events (daily/weekly/monthly/yearly `RRULE`, `EXDATE`, moved instances).

### Interview prep and study (no AI)
Two tabs that work **offline, with no AI and no account**: the engine is a hand-written question bank, rules and your own documents.
- **Interview › Practice:** 34 bilingual questions from **basic to advanced** (about you, behavioral/STAR, situational, problem solving, closing), each with what the interviewer is looking for and the structure of a strong answer. Choose the level, the type, how many questions, and the language you practice in (independent of the interface language). *Full interview* goes from basic to advanced.
- **Answer checker:** you write your answer (the way you would say it out loud) and a **rule-based checklist** scores it: STAR cues (situation, task, action, result), figures and results, key ideas of the question, filler words and hedging, "I" vs "we", length and structure. It checks the **form**, not whether your content is true or good, and says so.
- **Spaced repetition:** you rate each question (again / hard / good / easy) and it comes back sooner or later (SM-2 style). Daily streak and per-level and per-type averages under **Progress**.
- **Your documents:** paste or import (`.txt`, `.md`, `.docx`) your **CV** and the **job posting**: it generates questions from them (experience in what they ask for, gaps, figures from your CV) and compares the skills they ask for with those on your CV. You can also load **your own question bank** (`Q:` / `A:`, with an optional `[basic]` / `[intermediate]` / `[advanced]` level).
- **Study:** paste or import your notes, Q&A pairs and assignments, grouped by subject. From them it builds **flashcards** (definitions, fill-in-the-blank, topics to explain, your own Q&A), **multiple-choice quizzes**, **search in your notes** (BM25 with highlighting) and an **assignment breakdown**: for each question, how to structure the answer, the ideas from *your* notes to cover and where to find them, plus a check of your draft against those ideas. It points you to your own material; it doesn't write the answer for you.
- Everything is stored locally in `%APPDATA%\Subtitle Copilot\data`.

### Privacy and quota with Gemini
- **Reversible redaction:** emails, phone numbers, long numbers (accounts, cards, IDs), links with tokens, words you choose and, optionally, participant names are replaced with placeholders (`[EMAIL_1]`, `[DATO_2]`…) **before they leave your PC**. The reply comes back with those placeholders and the app puts the real data back: you see it, Google doesn't.
- **Daily quota counter** (requests and tokens, reset at midnight Pacific time like the free tier), with a warning at 80 % of the limit you set.

### Interface
- **English or Spanish:** the whole app (and the summaries, briefs and exported documents) follows the language you pick in Settings; English by default.
- **Liquid glass** on a transparent window, with a simulated blurred background on Windows 10.
- **Mini mode** with `Ctrl+Shift+M` and a floating captions **overlay**, both of which can be **hidden while screen sharing**.
- **Right-click menu** to cut, copy, paste and select all in any text field, and to copy selected text (captions, suggestions, summaries).
- **Power-saving mode** and adjustable transparency.
- **Full-screen games and apps:** detected (with the same signal Windows uses to silence notifications); the glass background and the provisional captions pause so they don't cost you performance.

### Installation and updates
- **Small installer:** the speech engine and model (~0.6–1 GB) are downloaded **on first run**, with progress and resume. With an NVIDIA GPU it fetches the CUDA build and `large-v3-turbo`; without one, the CPU build and `small`, which runs smoothly.
- **Automatic updates** from GitHub Releases: the installed app downloads the new version in the background and offers **Restart to update**. The portable copy only notifies you.
- **CI on GitHub Actions:** every change goes through type checking and tests; pushing a `vX.Y.Z` tag builds the installer on Windows and publishes the release.

## How it works

```mermaid
flowchart LR
  subgraph PC["Your PC (no audio ever leaves it)"]
    SYS["🔊 System audio<br/>(WASAPI loopback)"] --> SEG
    MIC["🎙️ Microphone"] --> SEG
    SEG["VAD segmenter<br/>(AudioWorklet, 100 ms)"] -->|"sentences + timings"| MAIN
    MAIN["Main process<br/>(Electron)"] -->|"16 kHz WAV + vocabulary"| WH["whisper.cpp server<br/>large-v3-turbo · CUDA · Silero VAD"]
    WH -->|text| MAIN
    MAIN -->|"echo, glossary, turns,<br/>voiceprint"| UI["UI · mini · overlay"]
    MAIN --> DB[("Meetings JSON<br/>+ memory + search")]
    RED["Data redaction<br/>[EMAIL_1]…"]
    CAL["📅 iCal calendar"] --> MAIN
    OLL["Ollama llama3.2:3b<br/>(local fallback)"]
  end
  MAIN --> RED -->|"text only, no sensitive data"| GEM["☁️ Google Gemini<br/>3.5 Flash-Lite"]
  GEM -->|"suggestions · brief · translation<br/>summary · answers"| MAIN
  MAIN -.->|"no key / no quota / offline"| OLL
```

**Lifecycle of an utterance:**
1. The **AudioWorklet** delivers 100 ms blocks at 16 kHz. The segmenter cuts the sentence after 0.6 s of silence and records when it started and ended.
2. The main process **normalizes the volume** and calls `whisper-server`: beam search on final sentences, with what was said before and the glossary as context.
3. The **echo filter** (comparing timings and words with what the other person said) and the **glossary correction** are applied. If the sentence comes from the other side, its **voiceprint** decides which participant it is.
4. If the other side spoke, their **turn** is assembled (fragments from the same voice with no pause longer than 2.5 s) and Gemini is asked for **2 replies** with structured JSON output, the meeting brief and the last 24 utterances. Sensitive data is swapped for placeholders before sending. If translation is on, the sentence is translated in parallel.
5. Every 5 sentences (or every minute), the meeting **brief** is updated in the background. When the call ends, the **summary** and the **memory** are generated together with the related meetings.

## Tech stack

| Part | Technology |
|---|---|
| Desktop app | Electron 45 (frameless transparent window, `contextIsolation` + `sandbox`) |
| Language | Strict TypeScript, bundled with esbuild |
| Audio | Web Audio API: `getDisplayMedia` with loopback, `AudioWorklet` |
| Transcription | whisper.cpp `whisper-server` (CUDA 12), `ggml-large-v3-turbo-q5_0` model, Silero VAD |
| Cloud AI | Google Gemini API (`streamGenerateContent`, SSE, `responseJsonSchema`, `thinkingLevel: MINIMAL`) |
| Local AI | Ollama + `llama3.2:3b` (fallback, or the main provider when offline) |
| Installer | electron-builder (NSIS) + electron-updater (GitHub Releases) |
| Tests | `node --test` (71 tests: segmenter, voiceprint, glossary, turns, privacy, calendar, search, export, translations, interview checker, study engine, interview and study IPC) + GitHub Actions |

## Requirements

- Windows 10 or 11 (64-bit).
- NVIDIA GPU recommended: tested on a 4 GB RTX 3050. It works on the CPU without one, about 10× slower.
- Node.js 20 or later (only to build from source).
- A free Gemini API key ([Google AI Studio](https://aistudio.google.com/apikey)). Optional if you only use the local AI with [Ollama](https://ollama.com/download).

## Installation

**To use it:** download the installer from [Releases](https://github.com/BrandonRP02/subtitle-meeting-brand/releases/latest). On first run it downloads the speech engine (you'll see the progress on the **Live** screen). Because the installer isn't signed with a paid certificate, Windows SmartScreen may warn you: **More info › Run anyway**.

**To build it from source:**

```bash
git clone https://github.com/BrandonRP02/subtitle-meeting-brand.git
cd subtitle-meeting-brand
npm install
npm run setup      # downloads whisper-server (CUDA), the large-v3-turbo model, Silero VAD and llama3.2:3b (if you have Ollama)
```

Set your Gemini key in one of two ways:
- **`.env` file:** copy `.env.example` to `.env` and set `GEMINI_API_KEY=your_key`. It goes in the project root, or next to `Subtitle Copilot.exe` in the packaged build.
- **From the app:** paste it in **Settings › Artificial intelligence**. It is stored **encrypted** with Windows DPAPI.

```bash
npm start          # run in development
npm run check      # type check + tests
npm run dist       # portable app in release/win-unpacked/ (with the models) and the small installer in Instalador/
```

**Publishing a version:** bump the number in `package.json`, add a section for it to `CHANGELOG.md`, then create and push the tag (`git tag v0.2.2 && git push --tags`). GitHub Actions builds the installer and publishes it with that section as the release notes; installed apps update themselves. To sign it, add the `CSC_LINK` (base64 .pfx certificate) and `CSC_KEY_PASSWORD` secrets to the repository.

`npm run setup -- --cpu` installs a CPU-only Whisper, which is much lighter.

## Usage

1. *(Optional)* Type the meeting **topic** on the **Live** screen.
2. Press **Start meeting** and join your call.
3. Read the captions and, when the other person asks something, **read one of the two suggestions**. They disappear once you finish reading. To copy them, click them or press `Ctrl+Alt+1` / `Ctrl+Alt+2`.
4. Type each participant's **name** in the *Participants* row that appears as their voices are detected.
5. `Ctrl+Shift+M` toggles **mini mode**.
6. Press **Stop and save**. The summary and the memory for the next call show up under **Meetings**, where you can **Search**, **✨ Ask** and **export**.

Under **Settings** you can switch the interface language, connect your calendar and Notion, turn on translation, choose what data to hide from Google and see today's quota.

### Local AI (optional, nothing leaves your PC)

**Settings › Local AI (Ollama)** walks you through it and shows whether everything is ready:

1. Download [Ollama for Windows](https://ollama.com/download/windows) (free) and install it.
2. Open Ollama once; it keeps running in the background. If it's installed but closed, **Check again** starts it for you.
3. Press **Download model** to fetch `llama3.2:3b` (about 2 GB, only once), with a progress bar.
4. Choose **On your PC (Ollama)** as the provider, or keep Gemini with the local fallback turned on.

It's free and private, but slower than Gemini, especially without an NVIDIA GPU.

## Measured performance

Measured on a Ryzen 5 5600H with a 4 GB RTX 3050.

| Metric | Result |
|---|---|
| Whisper `large-v3-turbo` (GPU), 9 s of audio | 0.45 – 0.7 s |
| From caption to suggestion on screen (Gemini 3.5 Flash-Lite) | **0.64 – 0.89 s** on a normal day; 1 – 3 s when Google's service is under load (the API itself took 0.9 – 2.2 s then) |
| Voiceprint of a sentence (identifying the participant) | < 40 ms (14 s sentence) |
| Live translation of a sentence | ~1 s, in parallel (doesn't delay suggestions) |
| Ask your meetings | 1.4 – 2.7 s |
| Summary of a short meeting (Gemini) | ~1 – 4.5 s |
| CPU with the app open, no meeting | ~0 % |
| CPU during a silent meeting | 6 – 8 % |
| VRAM with Gemini (Whisper only) | ~0.9 GB; released when the meeting ends |

What keeps it efficient:
- No continuous animations: on transparent Windows windows, every frame is copied to memory.
- A single background blur.
- AI processes run at low priority.
- Models are unloaded from memory when the meeting ends.
- The connection to Google is pre-warmed and reused through Chromium's `net.fetch`.

## Privacy and security

- **Audio is always processed on your PC** (including each participant's voiceprint). Only **text** is sent to Gemini: the transcript, the brief and the topic, **with sensitive data replaced by placeholders** (emails, phone numbers, long numbers and any words you choose).
- ⚠️ **On Gemini's free tier, Google may use what you send to improve its products, and human reviewers may read it** ([terms](https://ai.google.dev/gemini-api/terms)). If your meetings are confidential, use the **paid tier** (not used for training) or the **local AI (Ollama)** provider, with which nothing leaves your machine.
- **The API key, the calendar link and the Notion token** are never in the code or the installer:
  - the key is read from `.env`, which is excluded from Git;
  - or they are stored encrypted with DPAPI;
  - the UI never receives them back.
- **Hardened Electron:**
  - `contextIsolation`, `sandbox` and no `nodeIntegration`;
  - IPC bridge with a **channel allowlist**;
  - no navigation or new windows;
  - validated meeting IDs (no *path traversal*);
  - single instance;
  - PDFs are rendered in a hidden window **with JavaScript disabled**.
- **Meetings are stored locally only**, in `%APPDATA%\Subtitle Copilot\data`.

## Project structure

```
src/
├─ shared.ts            Shared types and default settings
├─ i18n.ts              Interface language: English (default) and Spanish dictionary
├─ main/                Main process (Node/Electron)
│  ├─ main.ts           Windows, IPC, session, echo, suggestions, brief, summary, translation
│  ├─ whisper.ts        whisper.cpp server: startup, queue, language, confidence
│  ├─ ai.ts             Gemini/Ollama providers: streaming, timeouts, fallback, redaction, quota
│  ├─ llm.ts            Prompts: suggestions, brief, summary with memory, translation, questions
│  ├─ text.ts           Turns, glossary, suggestion reading, language (pure, tested)
│  ├─ speakers.ts       Voiceprint (MFCC + pitch) and participant clustering
│  ├─ privacy.ts        Reversible redaction of sensitive data
│  ├─ search.ts         BM25 meeting index and context for "Ask"
│  ├─ memory.ts         Links between meetings and memory for the next call
│  ├─ ics.ts            iCal calendar parser (time zones, recurrence)
│  ├─ calendar.ts       Upcoming meetings and notifications
│  ├─ report.ts         Meeting document: Markdown, HTML (PDF) and Notion blocks
│  ├─ export.ts         Save Markdown/PDF, email and Notion
│  ├─ fullscreen.ts     Full-screen game/app detection
│  ├─ setup.ts          Speech engine download on first run
│  ├─ updater.ts        Automatic updates (GitHub Releases)
│  ├─ usage.ts          Daily Gemini quota counter
│  ├─ store.ts          Settings, meetings and encrypted secrets (DPAPI) / .env
│  ├─ questions.ts      Interview question bank (EN/ES) and picking by level, type and due date
│  ├─ answer.ts         Rule-based answer checker (STAR, figures, key ideas, fillers, length)
│  ├─ srs.ts            Spaced repetition (SM-2 style)
│  ├─ docs.ts           Sections, Q/A pairs, skills and CV-vs-job gap, questions from your documents
│  ├─ study.ts          Flashcards, quizzes, search in your notes, assignment breakdown
│  ├─ extract.ts        Text from .txt/.md/.docx (minimal ZIP reader, no dependencies)
│  ├─ progress.ts       Attempt history, streak and statistics
│  ├─ prep-store.ts     Document library and progress on disk
│  ├─ prep-ipc.ts       IPC channels for the Interview and Study tabs
│  └─ preload.ts        Secure bridge with a channel allowlist
└─ renderer/            UI (isolated browser)
   ├─ app.ts            Screens, suggestions, meetings, settings
   ├─ prep.ts           Interview and Study tabs
   ├─ capture.ts        System audio and microphone capture
   ├─ segmenter.ts      Voice detector and sentence segmentation
   ├─ overlay.ts        Floating captions
   ├─ i18n-dom.ts       Translates the static HTML when the language changes
   └─ static/           HTML, CSS (liquid glass) and AudioWorklet
tests/                  Tests (node --test), bundled with esbuild without Electron
scripts/                setup (engine download), tests, icons and post-packaging
.github/workflows/      CI: types + tests on every change; installer and release on every tag
```

## Known limitations

- Google Search grounding **isn't included in the free tier**: the brief is built from what the model already knows. For very new names, type them in the **topic** field.
- Gemini's free-tier limits aren't public and may change. If they run out, the app switches to the local AI on its own.
- **Participant identification** is a lightweight method (average voiceprint, no neural networks): it separates clearly different voices well (e.g. low and high), but two very similar voices may end up as the same person, and if two people talk over each other without a pause the sentence goes to one of them. You can fix the names afterwards.
- The calendar is read through its **iCal link** (read-only). Very complex recurrences (e.g. "the second Tuesday of every month") are approximated.
- **Notion** export needs your own integration; **email** opens a draft with the summary (`mailto:` links have a length limit, so the transcript doesn't fit).
- **Interview and Study run on rules, not AI:** the checker judges the form of an answer (structure, figures, key ideas, wording), not its truth or quality, and flashcards and quizzes are only as good as the notes you give them (definitions written as «X is…», «X: …» or full sentences work best). **PDF files aren't read yet**: copy the text and paste it, or save the document as `.docx`/`.txt`.
- Study tools are for learning from **your own material** and for breaking down assignments; don't use them where your school or exam rules forbid outside help.
- The installer **isn't signed** with a paid certificate, so SmartScreen may warn the first time.
- The blurred background on Windows 10 is a **simulated capture** that refreshes when the window moves or gains focus, not in real time.

## License

[MIT](LICENSE) © 2026 BrandonRP02
