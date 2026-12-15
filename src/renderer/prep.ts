// Pestañas «Interview», «Study», «Teach» y «Coach» como conversaciones: el asistente pregunta, explica y muestra resultados en
// mensajes; tú respondes en la caja de abajo. Las opciones y los documentos están en el panel lateral. Todo es local y sin IA:
// la lógica (preguntas, evaluación, tarjetas, planes, agendas) vive en el proceso principal.
import type { PrepTab, AgendaPlan, AssignItem, Card, CoachOverview, CoachStats, CoachTips, Coverage, DocMeta, Feedback, GapReport, InterviewStats, LessonPlan, LessonTopic, Passage, Question, QuizItem } from '../shared';
import { getLang, T, translateRendered } from '../i18n';
import { Chat, esc, type BotMsg, type Mode } from './chat';
import { answerXp, assemble, blanks, builderSteps, cardHint, contentWords, fiftyFifty, improveAnswer, keyLabels, kindOf, levelOf, sayIt, template, type L } from './guide';
import type { VoiceReport } from './voice';
import { coChat, coPractice, initCoach } from './prep/coach';
import { initPanels, loadXp, narrow, renderXp, setPanel } from './prep/common';
import { initInterview, ivChat, ivDocs, ivPractice, ivRefreshStats, ivStatsLine } from './prep/interview';
import { initStudy, loadSubjects, stChat, stRefresh, stStatsLine } from './prep/study';
import { initTeach, tcChat, tcLoad } from './prep/teach';

// ═══════════════════════════ INICIO Y CAMBIO DE IDIOMA ═══════════════════════════
const chats = () => [ivChat, stChat, tcChat, coChat];
/** app.ts avisa con «langchange» cuando el idioma ya está puesto: todo se repinta sin perder lo que estás haciendo. */
async function languageChanged() {
  ivStatsLine(); stStatsLine(); renderXp();
  await Promise.allSettled([ivPractice.relang(), coPractice.relang(), loadSubjects(), tcLoad(), ivDocs(), stRefresh()]);
  await Promise.allSettled(chats().map((c) => c.relang()));
}

export function initPrep() {
  renderXp();
  void loadXp();
  initPanels();
  initInterview();
  initStudy();
  initTeach();
  initCoach();
  document.querySelector('nav button[data-tab="interview"]')!.addEventListener('click', () => { void ivRefreshStats(); void ivDocs(); });
  document.querySelector('nav button[data-tab="study"]')!.addEventListener('click', () => void stRefresh());
  document.querySelector('nav button[data-tab="teach"]')!.addEventListener('click', () => void tcLoad());
  window.addEventListener('langchange', () => void languageChanged());
  window.addEventListener('resize', () => document.querySelectorAll<HTMLElement>('.chat-tab.panel-open').forEach((t) => { if (narrow()) setPanel(t, false, false); }));
}
