import React from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { Shot } from '../components/Shot';
import { Scrim, useU } from '../components/Cinema';
import { Tag, Title } from '../components/Text';
import { PHOTO } from '../config/assets';
import { COPY } from '../config/copy';
import { s } from '../config/timeline';

/** SCÈNE 2 — CEUX QUI FONT VIVRE LE PAYS (10,4 → 20,4 s). Temps locaux = secondes − 10,4. */
export const Scene2: React.FC = () => {
  const { u, isV } = useU();
  const tagPos = isV ? { left: 90 * u, bottom: 470 * u } : { left: 140 * u, top: 110 * u };
  const tbox: React.CSSProperties = isV
    ? { bottom: 260 * u, left: 80 * u, right: 80 * u }
    : { bottom: 150 * u, left: 140 * u, right: 'auto', width: 1300 * u, textAlign: 'left' };
  const al = isV ? 'center' : 'left';
  return (
    <AbsoluteFill style={{ background: '#000' }}>
      <Sequence from={0} durationInFrames={s(2.8)}>
        <Shot {...PHOTO.pool} dur={s(2.8)} zoom={[1.04, 1.2]} panX={[-3, 3]} focus="50% 55%" />
      </Sequence>
      <Sequence from={s(2.5)} durationInFrames={s(2.8)}>
        <Shot {...PHOTO.streetFood} dur={s(2.8)} zoom={[1.04, 1.18]} panY={[3, -3]} focus="50% 45%" />
      </Sequence>
      <Sequence from={s(5.0)} durationInFrames={s(2.8)}>
        <Shot {...PHOTO.fort} dur={s(2.8)} zoom={[1.06, 1.2]} panX={[4, -4]} focus="50% 60%" />
      </Sequence>
      <Sequence from={s(7.5)} durationInFrames={s(3.5)}>
        <Shot {...PHOTO.cars} dur={s(3.5)} zoom={[1.03, 1.15]} panY={[-3, 3]} focus="50% 50%" />
      </Sequence>

      <Scrim from="bottom" strength={0.82} />
      <Scrim from="top" strength={0.35} />

      <Tag text={COPY.s2.tags[0]} at={s(0.35)} until={s(2.6)} style={tagPos} />
      <Tag text={COPY.s2.tags[1]} at={s(2.75)} until={s(4.9)} style={tagPos} />
      <Tag text={COPY.s2.tags[2]} at={s(5.15)} until={s(7.4)} style={tagPos} />
      <Tag text={COPY.s2.tags[3]} at={s(7.65)} until={s(10)} style={tagPos} />

      <Title text={COPY.s2.a} at={s(0.25)} until={s(2.5)} size={108} style={tbox} align={al} />
      <Title text={COPY.s2.b} at={s(2.65)} until={s(4.9)} size={108} style={tbox} align={al} />
      <Title text={COPY.s2.c} at={s(5.05)} until={s(7.3)} size={108} style={tbox} align={al} />
      <Title text={COPY.s2.d} at={s(7.5)} until={s(10.3)} size={isV ? 78 : 82} italic weight={400} style={tbox} align={al} stagger={3} />
    </AbsoluteFill>
  );
};
