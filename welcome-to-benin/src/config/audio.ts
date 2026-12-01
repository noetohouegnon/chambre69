import { VOICE_OFFSET, VOICE_DURATION, TOTAL_SECONDS } from './timeline';

export const MIX = {
  voice: 1.0,
  sfx: 0.34,
  /** Points clés du volume de la musique (secondes du film → volume). La musique reste toujours sous la voix. */
  music: [
    [0, 0], [1.5, 0.20], [VOICE_OFFSET, 0.20], [VOICE_OFFSET + 1.5, 0.075],
    [25.5, 0.075], [27.84, 0.095], [51, 0.095], [52.5, 0.08],
    [VOICE_OFFSET + VOICE_DURATION - 0.5, 0.08], [VOICE_OFFSET + VOICE_DURATION + 1.6, 0.21],
    [TOTAL_SECONDS - 3.5, 0.21], [TOTAL_SECONDS, 0],
  ] as [number, number][],
};
