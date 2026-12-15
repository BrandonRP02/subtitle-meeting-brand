// Etiqueta VISIBLE de una idea clave. Las claves del banco ("english|español|raíz…") guardan formas pensadas para comparar
// texto (sin tildes y a veces solo la raíz: «comunicacion», «propuse»): aquí se corrigen para mostrarlas bien escritas.
type Lang = 'en' | 'es';

const ES_FIX: Record<string, string> = {
  analogia: 'analogía', asertiv: 'asertividad', bloque: 'bloqueos', merito: 'mérito', criterio: 'criterios', decidi: 'decisión',
  decidimos: 'decisiones', hipotesis: 'hipótesis', informacion: 'información', busco: 'lo que buscas', metrica: 'métrica',
  mision: 'misión', note: 'lo que detectaste', opcion: 'opciones', propuse: 'tu propuesta', razon: 'razón', relacion: 'relaciones',
  retroalimentacion: 'retroalimentación', perdon: 'perdón', exito: 'éxito', entend: 'entender', solucion: 'solución', hecho: 'lo hecho',
  dueno: 'responsable', respetuos: 'respeto', comunicacion: 'comunicación', organizacion: 'organización', documentacion: 'documentación',
  aprendi: 'aprendizaje', aplique: 'aplicar', desafio: 'desafío', reconoc: 'reconocimiento', trabaj: 'trabajo', tranquil: 'calma',
  complet: 'completado', escuche: 'escuchar', lidere: 'liderazgo', delegue: 'delegar', equivoque: 'error', investigo: 'investigar',
  aprendo: 'aprender', terminado: 'terminado', proximo: 'próximo', resolvi: 'resolver', mediar: 'mediar', asumi: 'responsabilidad',
  aparcar: 'dejar para después', temario: 'temario', fracaso: 'fracaso', rapidez: 'rapidez', equilibrio: 'equilibrio',
};
const EN_FIX: Record<string, string> = {
  responsib: 'responsibility', noticed: 'what you noticed', proposed: 'your proposal', looking: 'what you are looking for',
  blocked: 'blockers', done: 'what is done', park: 'park it for later', win: 'wins', tradeoff: 'trade-off', fail: 'failure',
};

/** "team|equipo|…" → «team» o «equipo» (bien escrito). Las claves de una sola palabra (habilidades del CV) se dejan tal cual. */
export function keyLabel(key: string, lang: Lang): string {
  const parts = key.split('|').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return key;
  if (lang === 'es') { const es = parts[1] ?? parts[0]; return ES_FIX[es] ?? es; }
  return EN_FIX[parts[0]] ?? parts[0];
}
