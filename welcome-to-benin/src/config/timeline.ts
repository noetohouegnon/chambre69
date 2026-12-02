import cues from './cues.json';

export const FPS = 30;
/** Le film est monté À PARTIR DE LA VOIX : tous les repères viennent de cues.json (généré par scripts/build_voice.py). */
export const LEAD = cues.lead;                       // silence musical avant la voix (s)
export const VOICE_OFFSET = LEAD;
export const VOICE_DURATION = cues.voiceLength;
export const TOTAL_SECONDS = cues.total;
export const TOTAL_FRAMES = Math.round(TOTAL_SECONDS * FPS);

export const s = (sec: number) => Math.round(sec * FPS);

/** Début / fin d'une phrase dite (secondes du film). */
export const cue = (id: string) => {
  const c = cues.cues.find((x) => x.id === id);
  if (!c) throw new Error(`cue inconnue : ${id}`);
  return { start: c.start + LEAD, end: c.end + LEAD };
};

/** Instant (secondes du film) où le n-ième mot `text` est prononcé (comparaison sans ponctuation ni casse). */
export const word = (text: string, nth = 0) => {
  const key = text.toLowerCase().replace(/[^a-zàâçéèêëîïôûùüÿœ0-9-]/g, '');
  const hits = cues.words.filter((w) => w.t === key);
  if (!hits[nth]) throw new Error(`mot introuvable : ${text} #${nth}`);
  return hits[nth].s + LEAD;
};
/** Fin du n-ième mot. */
export const wordEnd = (text: string, nth = 0) => {
  const key = text.toLowerCase().replace(/[^a-zàâçéèêëîïôûùüÿœ0-9-]/g, '');
  return cues.words.filter((w) => w.t === key)[nth].e + LEAD;
};

export const OVERLAP = 0.5;
const starts = {
  s1: 0,
  s2: cue('s_hotel').start - 0.15,
  s3: cue('s_etsi').start - 0.15,
  s4: cue('s_decouvrez').start - 0.2,
  s5: cue('s_merite').start - 0.15,
};
export const SCENES = [
  { id: 's1', label: '1 · Un monde de splendeurs', start: starts.s1, end: starts.s2 },
  { id: 's2', label: '2 · Ceux qui font vivre le pays', start: starts.s2, end: starts.s3 },
  { id: 's3', label: '3 · Le besoin de visibilité', start: starts.s3, end: starts.s4 },
  { id: 's4', label: '4 · Découvrir Welcome to benin', start: starts.s4, end: starts.s5 },
  { id: 's5', label: '5 · Conversion', start: starts.s5, end: TOTAL_SECONDS },
] as const;

/** Convertit un instant du film en image LOCALE à la scène `sceneStart`. */
export const local = (sceneStart: number) => (sec: number) => s(sec) - s(sceneStart);

/** Mots prononcés d'une phrase, avec leurs instants (secondes du film). */
export const spoken = (id: string) => {
  const c = cues.cues.find((x) => x.id === id);
  if (!c) throw new Error(`cue inconnue : ${id}`);
  return cues.words
    .filter((w) => w.s >= c.start - 0.001 && w.e <= c.end + 0.06)
    .map((w) => ({ t: w.t, s: w.s + LEAD, e: w.e + LEAD }));
};
