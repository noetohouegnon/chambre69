import React from 'react';
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from 'remotion';
import { FontGate } from './styles/fonts';
import { AudioTrack } from './audio/AudioTrack';
import { Cinema } from './components/Cinema';
import { Scene1 } from './scenes/Scene1';
import { Scene2 } from './scenes/Scene2';
import { Scene3 } from './scenes/Scene3';
import { Scene4 } from './scenes/Scene4';
import { Scene5 } from './scenes/Scene5';
import { OVERLAP, SCENES, TOTAL_FRAMES, s } from './config/timeline';

const COMPONENTS = [Scene1, Scene2, Scene3, Scene4, Scene5];

/** Film complet. Les scènes se chevauchent légèrement pour des fondus enchaînés. */
export const WTB: React.FC = () => {
  const frame = useCurrentFrame();
  const open = interpolate(frame, [0, 8], [0, 1], { extrapolateRight: 'clamp' });
  return (
    <FontGate>
      <AbsoluteFill style={{ background: '#000' }}>
        {SCENES.map((sc, i) => {
          const C = COMPONENTS[i];
          const from = s(sc.start);
          const last = i === SCENES.length - 1;
          const dur = (last ? TOTAL_FRAMES - from : s(sc.end) - from + s(OVERLAP));
          return (
            <Sequence key={sc.id} from={from} durationInFrames={dur} name={sc.label}>
              <SceneFade first={i === 0}><C /></SceneFade>
            </Sequence>
          );
        })}
        <Cinema />
        <AbsoluteFill style={{ background: '#000', opacity: 1 - open, pointerEvents: 'none' }} />
        <AudioTrack />
      </AbsoluteFill>
    </FontGate>
  );
};

const SceneFade: React.FC<{ first: boolean; children: React.ReactNode }> = ({ first, children }) => {
  const frame = useCurrentFrame();
  const o = first ? 1 : interpolate(frame, [0, s(OVERLAP)], [0, 1], { extrapolateRight: 'clamp' });
  return <AbsoluteFill style={{ opacity: o }}>{children}</AbsoluteFill>;
};
