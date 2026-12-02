import React from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import { Shot } from '../components/Shot';
import { Scrim, useU } from '../components/Cinema';
import { SyncTitle, Tag } from '../components/Text';
import { GoldDust } from '../components/Brand';
import { PHOTO } from '../config/assets';
import { OVERLAP, SCENES, cue, local, s, word } from '../config/timeline';

/**
 * SCÈNE 1 — « Le Bénin… Une terre de richesses, de rencontres et d'opportunités. »
 * Chaque ligne affichée apparaît au moment exact où elle est dite.
 */
export const Scene1: React.FC = () => {
  const { u, isV } = useU();
  const start = SCENES[0].start;
  const L = local(start);
  const end = SCENES[0].end + OVERLAP;
  const sb = cue('s_benin');
  const tagPos = isV ? { left: 90 * u, bottom: 230 * u } : { left: 140 * u, bottom: 130 * u };
  const ty = isV ? { top: '67%' } : { top: '40%' };
  return (
    <AbsoluteFill style={{ background: '#000' }}>
      <Sequence from={0} durationInFrames={s(2.9)}>
        <Shot {...PHOTO.ganvieStilt} dur={s(2.9)} zoom={[1.02, 1.14]} panY={[1.5, -1.5]} focus="50% 60%" fadeIn={8} fadeOut={14} />
      </Sequence>
      <Sequence from={L(2.7)} durationInFrames={s(2.5)}>
        <Shot {...(isV ? PHOTO.gaaniDancers : PHOTO.bouche)} dur={s(2.5)} zoom={[1.02, 1.12]} {...(isV ? { focus: '50% 38%' } : { focusPan: [30, 70] as [number, number] })} fadeIn={14} fadeOut={14} />
      </Sequence>
      <Sequence from={L(4.9)} durationInFrames={s(end) - L(4.9)}>
        <Shot {...PHOTO.grandPopoSunset} dur={s(end) - L(4.9)} zoom={[1.0, 1.08]} panY={[-1.5, 1.5]} focus="50% 55%" fadeIn={14} fadeOut={14} />
      </Sequence>

      <Scrim from="full" strength={0.16} />
      <Scrim from="bottom" strength={0.6} />
      <GoldDust count={22} opacity={0.6} />

      <SyncTitle id="s_benin" text="LE BÉNIN…" range={[0, 2]} sceneStart={start} until={word('une')} size={isV ? 138 : 150} weight={600} spacing={0.14} style={{ ...ty, paddingLeft: '0.14em' }} />
      <SyncTitle id="s_benin" text="Une terre de richesses," range={[2, 6]} sceneStart={start} until={word('de', 1)} size={isV ? 86 : 100} weight={400} italic style={ty} />
      <SyncTitle id="s_benin" text="de rencontres" range={[6, 8]} sceneStart={start} until={word('et')} size={isV ? 86 : 100} weight={400} italic style={ty} />
      <SyncTitle id="s_benin" text="et d’opportunités." range={[8, 10]} sceneStart={start} until={sb.end + 0.45} size={isV ? 86 : 100} weight={400} italic style={ty} />

      <Tag text="GANVIÉ" at={L(1.2)} until={L(2.9)} style={tagPos} />
      {!isV && <Tag text="BOUCHE DU ROY" at={L(3.1)} until={L(4.9)} style={tagPos} />}
      <Tag text="GRAND-POPO" at={L(5.1)} until={s(end)} style={tagPos} />
    </AbsoluteFill>
  );
};
