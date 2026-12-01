import React from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { Shot } from '../components/Shot';
import { Scrim, useU } from '../components/Cinema';
import { Tag, Title } from '../components/Text';
import { GoldDust } from '../components/Brand';
import { PHOTO, VIDEO } from '../config/assets';
import { COPY } from '../config/copy';
import { s } from '../config/timeline';

/** SCÈNE 1 — LE BÉNIN, UN MONDE DE SPLENDEURS (0 → 10,4 s). Objectif : stopper le défilement. */
export const Scene1: React.FC = () => {
  const { u, isV } = useU();
  const tagPos = isV ? { left: 90 * u, bottom: 190 * u } : { left: 140 * u, bottom: 130 * u };
  return (
    <AbsoluteFill style={{ background: '#000' }}>
      <Sequence from={0} durationInFrames={s(4.3)}>
        <Shot {...PHOTO.ganvieStilt} dur={s(4.3)} zoom={[1.02, 1.2]} panY={[2, -2]} focus="50% 60%" fadeIn={10} fadeOut={14} />
      </Sequence>
      <Sequence from={s(3.7)} durationInFrames={s(3.4)}>
        <Shot src={isV ? VIDEO.heroPortrait : VIDEO.heroLandscape} kind="video" dur={s(3.4)} orient="l" videoFrom={8.0} zoom={[1.05, 1.12]} fadeIn={14} fadeOut={14} />
      </Sequence>
      <Sequence from={s(6.7)} durationInFrames={s(2.3)}>
        <Shot {...PHOTO.bouche} dur={s(2.3)} zoom={[1.04, 1.14]} focusPan={[18, 70]} focus="50% 50%" fadeIn={14} fadeOut={14} />
      </Sequence>
      <Sequence from={s(8.6)} durationInFrames={s(2.3)}>
        <Shot {...PHOTO.grandPopoSunset} dur={s(2.3)} zoom={[1.03, 1.14]} panY={[-2, 2]} focus="50% 55%" fadeIn={14} fadeOut={14} />
      </Sequence>

      <Scrim from="full" strength={0.18} />
      <Scrim from="bottom" strength={0.55} />
      <GoldDust count={26} opacity={0.65} />

      <Title text={COPY.s1.a} at={s(2.3)} until={s(5.3)} size={isV ? 138 : 150} weight={600} spacing={0.14} caps
        style={{ top: isV ? '56%' : '38%', paddingLeft: '0.14em' }} stagger={5} />
      <Title text={COPY.s1.b} at={s(5.5)} until={s(10.1)} size={isV ? 84 : 104} weight={400} italic
        style={{ top: isV ? '56%' : '38%' }} stagger={4} />

      <Tag text="GANVIÉ" at={s(0.9)} until={s(3.7)} style={tagPos} />
      <Tag text="BOUCHE DU ROY" at={s(6.9)} until={s(8.8)} style={tagPos} />
      <Tag text="GRAND-POPO" at={s(8.8)} until={s(10.4)} style={tagPos} />
    </AbsoluteFill>
  );
};
