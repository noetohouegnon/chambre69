import { cue, LEAD, TOTAL_SECONDS, VOICE_DURATION } from './timeline';

const voiceEnd = LEAD + VOICE_DURATION;

export const MIX = {
  voice: 1.0,
  sfx: 0.34,
  /** Points clés du volume de la musique (secondes du film → volume). La musique reste toujours sous la voix. */
  music: [
    [0, 0], [0.8, 0.20], [LEAD, 0.20], [LEAD + 1.4, 0.075],
    [cue('s_decouvrez').start - 0.4, 0.075], [cue('s_decouvrez').start, 0.095],
    [cue('s_merite').start - 0.5, 0.095], [cue('s_merite').start + 0.5, 0.08],
    [voiceEnd - 0.4, 0.08], [voiceEnd + 1.0, 0.2],
    [TOTAL_SECONDS - 1.2, 0.2], [TOTAL_SECONDS, 0],
  ] as [number, number][],
};
