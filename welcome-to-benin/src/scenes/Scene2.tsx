import React from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { Shot } from '../components/Shot';
import { Scrim, useU } from '../components/Cinema';
import { SyncTitle } from '../components/Text';
import { CLIP, PHOTO } from '../config/assets';
import { OVERLAP, SCENES, cue, local, s } from '../config/timeline';

/** SCÈNE 2 — « Un hôtel qui accueille. Un restaurant… Un guide… Un chauffeur… » : une image + une phrase affichée par phrase dite. */
export const Scene2: React.FC = () => {
  const { u, isV } = useU();
  const start = SCENES[1].start;
  const L = local(start);
  const end = SCENES[1].end + OVERLAP;
  const ids = ['s_hotel', 's_resto', 's_guide', 's_chauffeur'] as const;
  const c = ids.map((i) => cue(i));
  // chaque plan commence légèrement avant la phrase et dure jusqu'au début de la suivante
  const t0 = [start, c[1].start - 0.12, c[2].start - 0.12, c[3].start - 0.12];
  const t1 = [c[1].start + 0.25, c[2].start + 0.25, c[3].start + 0.25, end];
  const box: React.CSSProperties = isV
    ? { bottom: 310 * u, left: 80 * u, right: 80 * u }
    : { bottom: 150 * u, left: 140 * u, right: 'auto', width: 1200 * u, textAlign: 'left' };
  const al = isV ? 'center' : 'left';
  const dur = (i: number) => s(t1[i]) - s(t0[i]);
  const shots = [
    <Shot key="a" src={isV ? CLIP.hotel.v : CLIP.hotel.h} kind="video" dur={dur(0)} zoom={[1.0, 1.07]} />,
    <Shot key="b" src={isV ? CLIP.chef.v : CLIP.chef.h} kind="video" dur={dur(1)} zoom={[1.0, 1.07]} />,
    <Shot key="c" {...(isV ? PHOTO.pythonTemple : PHOTO.palace)} dur={dur(2)} zoom={[1.03, 1.12]} panX={[2, -2]} focus="50% 55%" />,
    <Shot key="d" src={isV ? CLIP.chauffeur.v : CLIP.chauffeur.h} kind="video" dur={dur(3)} zoom={[1.0, 1.07]} />,
  ];
  return (
    <AbsoluteFill style={{ background: '#000' }}>
      {shots.map((sh, i) => (
        <Sequence key={i} from={L(t0[i])} durationInFrames={dur(i)}>
          {sh}
        </Sequence>
      ))}
      <Scrim from="bottom" strength={0.85} />
      {ids.map((id, i) => (
        <SyncTitle key={id} id={id} text={['Un hôtel qui accueille.', 'Un restaurant qui fait découvrir ses saveurs.', 'Un guide qui transmet son histoire.', 'Un chauffeur qui facilite le voyage.'][i]}
          sceneStart={start} until={t1[i] - 0.05} size={isV ? 92 : 88} weight={600} style={box} align={al} />
      ))}
    </AbsoluteFill>
  );
};
