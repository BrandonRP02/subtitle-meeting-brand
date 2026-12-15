<div align="center">

<img src="assets/logo.svg" width="96" alt="Subtitle Copilot logo" />

# Subtitle Copilot

**A meeting copilot for Windows: live Spanish and English captions, reply suggestions while people are still talking, and summaries that remember what was left open from one call to the next. Plus tools to prepare for job interviews, study and teach, with no AI required.**

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?logo=windows&logoColor=white)
![MIT License](https://img.shields.io/badge/license-MIT-green)
[![CI](https://github.com/BrandonRP02/subtitle-meeting-brand/actions/workflows/ci.yml/badge.svg)](https://github.com/BrandonRP02/subtitle-meeting-brand/actions/workflows/ci.yml)
[![Download](https://img.shields.io/github/v/release/BrandonRP02/subtitle-meeting-brand?label=download)](https://github.com/BrandonRP02/subtitle-meeting-brand/releases/latest)

</div>

<p align="center">
  <img src="docs/img/live.png" alt="Live screen: captions labeled with each participant's name, a Spanish sentence translated into English, and two reply suggestions" width="900" />
</p>

## What is it for?

Subtitle Copilot helps you follow and take part in calls in a language that is not your first one, and remember what was agreed afterwards. It listens to the call (Zoom, Meet, Teams, Discord… anything playing on your PC) and to your microphone, and:

1. **Shows live captions** in Spanish and English, and can **translate** what the other side says as they say it.
2. **Tells participants apart** by their voice (Person 1, Person 2…, which you can rename).
3. **Suggests two replies** that fit the topic of the meeting when someone finishes speaking, so you can read one out loud.
4. **Summarizes the meeting** when it ends and keeps a **memory for the next call**: what is still pending, what to prepare and what to improve.
5. **Answers questions about all your past meetings** ("what did I promise Juan about the budget?"), citing the meeting each fact comes from.

It also includes four tabs for **interviews, studying, teaching and meeting skills** that work offline with no account. They guide you step by step instead of leaving you in front of a blank page, and they can use your AI provider for example answers if you ask.

> The interface is in **English** by default and can be switched to **Spanish** in Settings. Captions, translation and reply suggestions work in both languages.

## Screenshots

### Interview practice: never start from a blank page

| 1. Start a session with your job posting and CV | 2. Each question shows a picture of a strong answer, with help |
|:---:|:---:|
| <img src="docs/img/session.png" alt="Interview session form: paste the job posting and your CV, then press Start session" width="430" /> | <img src="docs/img/interview.png" alt="Interview question with a picture of the answer structure (Situation, Task, Action, Result) and buttons for hints, a template, a step-by-step builder and AI examples" width="430" /> |

| 3. Answer by voice or text: score, map of your answer and what to improve | 4. Your voice and tone: pace, pauses, intonation, volume and fillers |
|:---:|:---:|
| <img src="docs/img/feedback.png" alt="Evaluation: score ring, a map of the answer in green and red, and bars for each point of the checklist" width="430" /> | <img src="docs/img/voice.png" alt="Voice and tone report with a gauge and a tip for pace, pauses, intonation, volume and filler words" width="430" /> |

### Teaching, meetings and mini mode

<p align="center">
  <img src="docs/img/teach.png" alt="Teach: a lesson plan built from your notes, with a coloured timeline of the class and phrases you could say at each step" width="760" />
</p>

| Mini mode (always on top) | Meetings: summary, participants, export and memory |
|:---:|:---:|
| <img src="docs/img/mini.png" alt="Mini mode with captions and reply suggestions" width="300" /> | <img src="docs/img/meetings.png" alt="Meeting detail: export to Markdown, PDF, email or Notion, participant names and a summary that follows up on earlier sessions" width="560" /> |

> The screenshots use made-up example data.

## Features

### Live meetings
- **Live captions in English and Spanish**, transcribed **on your own PC** with Whisper: your voice never leaves your machine.
- **Fast on any PC:** the app picks the speech model your computer can run in real time (a large one with a capable NVIDIA graphics card, a smaller one on the processor), skips silence instead of guessing, and drops text Whisper invents from noise ("Thanks for watching", looping phrases, other alphabets, stray sounds). If the graphics card cannot be used, it switches to the processor on its own, and if captions fall behind it moves to a lighter model for the next call.
- **Two sources:** the audio of the call ("Other person") and your microphone ("You"), with an echo filter so the other person is not repeated as you.
- **Each participant on their own:** voices are grouped into Person 1, Person 2… with their own color. Name them with one click and the name is used in captions, suggestions, summaries and search.
- **Live translation** between Spanish and English under each sentence.
- **Two reply suggestions** that answer what was asked, in the other person's language, kept on topic by a live brief of the meeting (topic, context, glossary and open items). They do not vanish while the other person keeps talking.
- **Shortcuts:** `Ctrl+Alt+1` / `Ctrl+Alt+2` copy a suggestion from any app during the meeting.
- **Mini mode** (`Ctrl+Shift+M`) and a floating captions **overlay**, both of which can be **hidden while you share your screen**.
- **Meeting vocabulary:** names and terms you add are passed to the speech engine, and their misspellings are corrected automatically.

### Summaries with memory
- **Automatic summary** when the call ends: key points, decisions, tasks, **follow-up on earlier sessions**, **for the next call** and **how to improve next time**.
- **Memory between meetings:** the next meeting on the same topic starts with what was left open.
- **Ask your meetings:** search over transcripts, translations, summaries and memory, and answers that cite their sources.
- **Export** any meeting to **Markdown**, **PDF**, **email** (a draft addressed to the calendar attendees) or **Notion**.

### Calendar
- Connect **Google Calendar or Outlook** with the **private iCal link** of your calendar: no accounts or permissions to grant.
- The Live screen shows your next meeting and uses it as the topic with one click; a notification a few minutes before reminds you of what was left pending on that topic.

### Interview, Study, Teach and Coach (work offline; AI optional)
Four tabs that work **offline**, with a hand-written question bank, fixed rules and your own documents. Each tab is a **chat**: the assistant asks, shows flashcards, quizzes, lesson plans or agendas as messages, and you answer in the box at the bottom. Quick-action buttons sit above the box, and the options and your documents live in a side panel you can hide:
- **Interview:** 46 bilingual questions from **basic to advanced** (about you, behavioral/STAR, situational, problem solving, closing, work meetings), each with what the interviewer looks for and the structure of a strong answer. A **checklist scores your written answer** (STAR cues, figures, key ideas, filler words, length) and spaced repetition brings back the questions you find hard. Add your **CV** and a **job posting** (`.pdf`, `.docx`, `.txt`, `.md`, pasted or dragged in) to get questions generated from them and to see **which skills the posting asks for that your CV does not mention**.
  **Mock interview:** the questions one after another, like the real one, with **2 minutes each**, no hints and no score until the end; then a **full report** (overall score, each question, your voice, what to improve first and what you already do well) that you can **save as PDF**.
  **Never start from a blank page:** under each question there are **three hints** (the structure, the ideas worth mentioning, how to start), an **answer template** with `[blanks]` to fill in, a **step-by-step builder** that asks you for each part (Situation → Task → Action → Result) and joins your sentences into one answer, and, if you want, **three example answers written by your AI provider** (short, complete and for little experience) that you can use as a starting point.
- **Study:** turn your notes and assignments into **flashcards** (with hints, and a check of how much you remembered), **quizzes** (with a 50/50 lifeline and streak bonuses), **search in your notes**, an optional **"explain it simply" with AI** that only uses your notes, and an **assignment breakdown** that points you to the right part of your own material. Set your **exam date** and it tells you how many cards to review each day.
- **Teach:** pick a topic from your notes and the length of the class and get a **lesson plan**: objectives, a minute-by-minute timeline with **phrases you could say** at each step, vocabulary, questions with answers, an exit ticket and tasks to follow up. Exports to Markdown, lets you rehearse the explanation, and a **"student" asks you questions** so you practice answering them, with a good answer taken from your notes after each one.
- **Answer by voice:** press the microphone and say your answer. It is transcribed on your PC and you also get a **voice and tone report** (pace, pauses, intonation, volume and filler words) with simple gauges and tips. The comfortable pace depends on the language (English 110–170 words per minute, Spanish 130–190).
- **Easy to understand at a glance:** each question shows its structure as a picture (📍 Situation → 🎯 Task → 🛠️ Action → 🏆 Result), and the evaluation shows a map of your answer, a score ring, bars per point, what to improve explained one by one and a **stronger version of your own answer** to practice.
- **Sessions:** paste the job posting and your CV (or your notes) and press **Start session**; that data belongs to that session. **New session** starts again from zero; the previous session's documents go to a trash on your PC and **Undo** brings them back for 7 days.
- **Points and levels:** practicing in these tabs earns experience points, with a level bar in the sidebar and a small celebration when you do well. An optional **daily reminder** (a Windows notification, once a day) tells you when flashcards or questions are due and how many days are left until your exam.
- **Coach:** measures **your own habits in your saved meetings** (talking time, pace, questions, filler words, interruptions, commitments with a date), helps you **plan a meeting** with a timed agenda and lets you **rehearse 12 work-meeting situations**.

Everything in these tabs is stored on your PC. The checker judges the *form* of an answer, not whether its content is true or good, and says so.

## Choose your AI provider

Suggestions, translation, summaries and answers use an AI service that you connect **with your own API key**. Pick the provider and the model in **Settings › Artificial intelligence**; each provider keeps its own key.

| Provider | Where to get a key |
|---|---|
| Google Gemini | [Google AI Studio](https://aistudio.google.com/apikey) (free plan available) |
| Anthropic Claude | [Anthropic Console](https://platform.claude.com/settings/keys) |
| OpenAI | [OpenAI Platform](https://platform.openai.com/api-keys) |
| Groq | [GroqCloud](https://console.groq.com/keys) (free plan available) |
| OpenRouter | [OpenRouter](https://openrouter.ai/keys) |
| Mistral | [La Plateforme](https://console.mistral.ai/api-keys) |
| DeepSeek | [DeepSeek Platform](https://platform.deepseek.com/api_keys) |
| xAI Grok | [xAI Console](https://console.x.ai) |
| Together AI | [Together](https://api.together.ai/settings/api-keys) |
| Cerebras | [Cerebras Cloud](https://cloud.cerebras.ai) |

When you save a key the app checks it and lists the models available on your account. Without a key you can still use the speech-to-text captions and the Interview, Study, Teach and Coach tabs.

## Getting started

1. Download the installer from [Releases](https://github.com/BrandonRP02/subtitle-meeting-brand/releases/latest). Because the installer is not signed with a paid certificate, Windows SmartScreen may warn you: **More info › Run anyway**.
2. On first run the app downloads the speech engine (progress shows on the **Live** screen).
3. Open **Settings › Artificial intelligence**, choose a provider, paste your API key and press **Save key**.
4. *(Optional)* Type the meeting **topic** on the **Live** screen, press **Start meeting** and join your call.
5. Read the captions and, when the other person asks something, read one of the two suggestions. When the call ends, press **Stop and save**: the summary and the memory for the next call appear under **Meetings**.

You can also keep keys in a `.env` file instead of the app: copy `.env.example` to `.env` and fill in only the providers you use. Keys saved in Settings take priority.

**Requirements:** Windows 10 or 11 (64-bit) and, for the AI features, an API key from one of the providers above.

### Signing the installer (for maintainers)

Pushing a `vX.Y.Z` tag builds and publishes the installer. It is signed automatically as soon as one of these is set up in the repository (**Settings › Secrets and variables › Actions**); without them it is published unsigned, as now:

- **Azure Trusted Signing** (the cheapest option for individuals): create a Trusted Signing account and certificate profile in Azure and an app registration with the *Trusted Signing Certificate Profile Signer* role. Then add the secrets `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET`, and the variables `AZURE_SIGNING_ENDPOINT` (e.g. `https://eus.codesigning.azure.net`), `AZURE_SIGNING_ACCOUNT`, `AZURE_SIGNING_PROFILE` and `AZURE_SIGNING_PUBLISHER` (the name on the certificate).
- **A code-signing certificate (.pfx)** from a certificate authority: add the secrets `CSC_LINK` (the .pfx encoded in base64) and `CSC_KEY_PASSWORD`.

The release job prints the signature status of the installer, so you can check it worked. A signed installer stops the SmartScreen warning once the certificate builds reputation.

## Privacy and security

- **Audio is always processed on your PC**, including each participant's voiceprint. Only **text** goes to the AI provider you choose: the transcript, the brief and the topic.
- **Sensitive data stays here:** emails, phone numbers, long numbers (accounts, cards, IDs), links with tokens, any words you choose and, optionally, participant names are replaced with placeholders **before anything is sent**, and put back when the reply arrives.
- ⚠️ **Free plans of some providers may use what you send to improve their products.** If your meetings are confidential, use a paid plan that does not train on your data and read your provider's terms.
- **API keys, the calendar link and the Notion token** are stored encrypted with Windows, are never shown again, never written to logs and removed from error messages. They are never part of the installer or of this repository.
- **Meetings and your study material are stored only on your PC.**
- The app is hardened: sandboxed windows, a strict list of allowed channels between the interface and the system, and PDFs rendered with JavaScript disabled.

## Known limitations

- Participant identification is lightweight: clearly different voices are separated well, but two very similar voices may be merged, and you can fix the names afterwards.
- The calendar is read through its iCal link (read-only); very complex recurrences are approximated.
- The Interview, Study, Teach and Coach tabs run on rules; AI is only used when you press «Example answers (AI)» or «Explain it simply (AI)», and it then receives only the question (plus your CV and job posting if you allow it) or the excerpts of your notes it needs. PDFs must contain text: scanned (image-only) or password-protected PDFs can't be read.
- Study tools are for learning from **your own material**; don't use them where your school or exam rules forbid outside help.
- The blurred background on Windows 10 is a simulated capture that refreshes when the window moves.

## License

[MIT](LICENSE) © 2026 BrandonRP02
