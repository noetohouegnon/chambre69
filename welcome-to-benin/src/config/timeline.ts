export const FPS = 30;
export const TOTAL_SECONDS = 75;
export const TOTAL_FRAMES = TOTAL_SECONDS * FPS; // 2250
/** La voix off démarre 2 s après le début du film (ouverture musicale). */
export const VOICE_OFFSET = 2.0;
export const VOICE_DURATION = 64.44;

export const s = (sec: number) => Math.round(sec * FPS);

/** Découpage des scènes (secondes du film). Chaque scène déborde de OVERLAP pour le fondu enchaîné. */
export const OVERLAP = 0.5;
export const SCENES = [
  { id: 's1', label: '1 · Un monde de splendeurs', start: 0, end: 10.4 },
  { id: 's2', label: '2 · Ceux qui font vivre le pays', start: 10.4, end: 20.4 },
  { id: 's3', label: '3 · Le besoin de visibilité', start: 20.4, end: 27.64 },
  { id: 's4', label: '4 · Découvrir Welcome to benin', start: 27.64, end: 52.4 },
  { id: 's5', label: '5 · Conversion', start: 52.4, end: 75 },
] as const;
