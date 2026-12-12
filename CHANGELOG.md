# Changelog

## Unreleased

- **New Interview tab (no AI):** practice with 34 bilingual questions from basic to advanced (about you, behavioral/STAR, situational, problem solving, closing). A rule-based checker scores each answer on STAR cues, figures, key ideas, filler words and length, and says what to add; spaced repetition brings back what you rated *Again* or *Hard*; a *Progress* view shows your streak and your average by level and type.
- **Your documents for interviews:** add your CV and a job posting (paste, or import `.txt`, `.md`, `.docx`) to get generated questions and a skills comparison, or load your own `Q:` / `A:` question bank.
- **New Study tab (no AI):** turn your notes into flashcards (spaced repetition) and multiple-choice quizzes, search them (*Ask my notes*), and break down an assignment: structure of the answer, ideas from your notes and where to find them, plus a check of your draft against those ideas.
- Practice language is independent of the interface language; everything is stored locally and works offline.
- Search refactored so the BM25 ranking is reusable (no change in behavior).
- 39 new tests (71 in total): the interview checker, spaced repetition, study engine, progress and the whole library → practice → review flow through the IPC channels, plus the check that every new text has its Spanish translation.

## v0.3.1

**Download:** `Subtitle-Copilot-Setup-0.3.1.exe`. If you already have v0.3.0 installed, the app offers the update on its own.

- **Right-click menu:** cut, copy, paste and select all in text fields, and copy any selected text (captions, suggestions, summaries).
- **Local AI step by step:** *Settings › Local AI (Ollama)* shows whether Ollama is installed, running and has the model, links to the download page, starts Ollama if it's closed and downloads the model with a progress bar.
- Ollama is now found at its default install path even when it isn't on the `PATH`.

## v0.3.0

**Download:** `Subtitle-Copilot-Setup-0.3.0.exe`. If you already have v0.2.x installed, the app offers the update on its own. After updating, the interface is in English: to keep it in Spanish, choose *Español* under *Settings › Interface language*.

- **English or Spanish interface:** the app is now in English by default; pick Spanish under *Settings › Interface language*. Summaries, the live meeting brief, answers to *Ask*, exported documents (Markdown, PDF, email, Notion) and notifications follow the chosen language. Reply suggestions still use the other person's language. Switching languages takes effect right away, even mid-meeting.
- Meetings saved with the Spanish brief format keep working (topic and glossary are read in both languages).
- Documentation, release notes and CI in English; README screenshots with the English interface.
- New test that fails if any interface text is missing its Spanish translation.

## v0.2.1

**Download:** `Subtitle-Copilot-Setup-0.2.1.exe`. If you already have v0.2.0 installed, the app offers the update on its own (it only downloads what changed).

- **Fixed:** the recording clock ("00:00") showed in the title bar with no meeting running, and the speech-engine download bar and the participants row could stay visible while empty: those elements' styles overrode the `hidden` attribute.
- README with new screenshots: participants, translation, asking your meetings, export, calendar, first run and privacy.

## v0.2.0

**Download:** `Subtitle-Copilot-Setup-0.2.0.exe` (≈109 MB). On first run it downloads the speech engine (GPU build with NVIDIA, CPU build without). Windows SmartScreen may warn you because the installer isn't signed: *More info › Run anyway*.

- **Participants:** each voice on the other side is identified as Person 1, 2… (local voiceprint) and you can name them. Suggestions reply to whoever asked the question.
- **Ask your meetings:** search across transcripts, translations, summaries and memory, with AI answers that cite the meeting they came from.
- **Calendar** (Google Calendar or Outlook through a private iCal link): the next meeting as the topic with one click, its attendees, and a heads-up notification with what was left pending last time.
- **Export** to Markdown, PDF, email or Notion.
- **Privacy with Gemini:** emails, phone numbers, long numbers, words you choose and (optionally) names are hidden before the text is sent to Google and restored in the reply. Daily quota counter.
- **Live translation** ES↔EN and `Ctrl+Alt+1` / `Ctrl+Alt+2` **shortcuts** to copy suggestions from any app.
- **Full-screen games and apps:** the glass background and provisional captions pause.
- **109 MB installer** (previously 919 MB) and **automatic updates**.
- Fixed: without Ollama installed, the app could hang with an error when starting a meeting.

## v0.1.0

First release: live ES/EN captions with Whisper on the GPU, two reply suggestions with Gemini or Ollama, summaries with cross-session memory, mini mode and overlay.
