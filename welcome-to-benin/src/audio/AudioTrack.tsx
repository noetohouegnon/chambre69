import React from 'react';
import { Audio, Sequence, interpolate, staticFile } from 'remotion';
import { AUDIO } from '../config/assets';
import { MIX } from '../config/audio';
import { FPS, VOICE_OFFSET, s } from '../config/timeline';

/** Piste sonore : voix off (ElevenLabs), musique originale (toujours sous la voix), effets de transition. */
export const AudioTrack: React.FC = () => {
  const keys = MIX.music;
  const musicVol = (f: number) => {
    const t = f / FPS;
    return interpolate(t, keys.map((k) => k[0]), keys.map((k) => k[1]), { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  };
  return (
    <>
      <Audio src={staticFile(AUDIO.music)} volume={musicVol} />
      <Audio src={staticFile(AUDIO.sfx)} volume={MIX.sfx} />
      <Sequence from={s(VOICE_OFFSET)}>
        <Audio src={staticFile(AUDIO.voice)} volume={MIX.voice} />
      </Sequence>
    </>
  );
};
