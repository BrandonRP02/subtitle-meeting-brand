import { contextBridge, ipcRenderer } from 'electron';

// Puente mínimo entre la interfaz y el proceso principal: solo estos canales, nada más.
const INVOKE = new Set([
  'settings:get', 'settings:set', 'engine:status', 'session:start', 'session:stop', 'audio:segment',
  'meetings:list', 'meetings:get', 'meetings:delete', 'meetings:summarize', 'meetings:summarizing', 'clipboard:copy',
  'ai:setKey', 'ai:keyState', 'ai:openKeyPage', 'meeting:topic', 'suggestion:copy',
  'meetings:speaker', 'meetings:search', 'meetings:ask',
  'export:markdown', 'export:pdf', 'export:email', 'export:notion', 'notion:setToken', 'notion:status',
  'calendar:setUrl', 'calendar:status', 'calendar:upcoming',
  'usage:get', 'setup:state', 'setup:run', 'update:get', 'update:install', 'update:open', 'whatsnew:get', 'whatsnew:done', 'fullscreen:get',
  'win:state', 'win:minimize', 'win:maximize', 'win:bounds', 'win:setBounds', 'win:close', 'win:mini', 'win:pin', 'backdrop:get',
  // entrevistas y estudio
  'prep:docs:list', 'prep:docs:get', 'prep:docs:add', 'prep:docs:delete', 'prep:docs:import', 'prep:docs:importData',
  'prep:iv:gap', 'prep:iv:state', 'prep:iv:start', 'prep:iv:evaluate', 'prep:iv:grade', 'prep:iv:relang',
  'prep:st:stats', 'prep:st:cards', 'prep:st:grade', 'prep:st:quiz', 'prep:st:quizResult', 'prep:st:ask', 'prep:st:assign', 'prep:st:check', 'prep:reset',
  'prep:teach:topics', 'prep:teach:plan', 'prep:teach:save', 'prep:coach:overview', 'prep:coach:agenda', 'prep:coach:save',
  'prep:ai:examples', 'prep:ai:explain', 'prep:voice:transcribe', 'prep:voice:warm', 'prep:voice:ready', 'prep:session:info', 'prep:session:new',
  'prep:session:undo', 'prep:xp:get', 'prep:xp:add', 'prep:exam:get', 'prep:exam:set', 'prep:report:pdf',
]);
const EVENTS = new Set([
  'caption', 'suggestions', 'error', 'notice', 'settings', 'mini', 'pin', 'bounds', 'backdrop', 'brief', 'summary-status',
  'translation', 'sug-copied', 'speakers', 'calendar', 'calendar-use', 'usage', 'setup', 'update', 'fullscreen', 'open-tab',
]);

const api = {
  invoke: (channel: string, ...args: unknown[]) => {
    if (!INVOKE.has(channel)) return Promise.reject(new Error(`Canal no permitido: ${channel}`));
    return ipcRenderer.invoke(channel, ...args);
  },
  on: (channel: string, cb: (payload: any) => void) => {
    if (!EVENTS.has(channel)) throw new Error(`Evento no permitido: ${channel}`);
    const h = (_: unknown, p: unknown) => cb(p);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
};
contextBridge.exposeInMainWorld('api', api);
export type Api = typeof api;
