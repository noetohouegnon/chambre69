import { Easing, interpolate } from 'remotion';

export const easeOut = Easing.bezier(0.22, 1, 0.36, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);

/** Progression 0→1 entre deux images, avec courbe douce. */
export const prog = (frame: number, from: number, dur: number, ease = easeOut) =>
  interpolate(frame, [from, from + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: ease });

/** Opacité avec fondu d'entrée/sortie (images locales). */
export const fadeIO = (frame: number, dur: number, fin = 8, fout = 8) =>
  Math.min(
    interpolate(frame, [0, fin], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
    interpolate(frame, [dur - fout, dur], [1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }),
  );

/** Pseudo-aléatoire déterministe (rendu reproductible). */
export const rnd = (seed: number) => {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};
