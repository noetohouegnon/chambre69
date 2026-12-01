import React from 'react';
import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';
import { Scrim, useU } from '../components/Cinema';
import { Title } from '../components/Text';
import { GoldDust, GoldRule, LogoReveal } from '../components/Brand';
import { Shot } from '../components/Shot';
import { PHOTO } from '../config/assets';
import { BRAND, COLORS, FONTS } from '../config/brand';
import { COPY } from '../config/copy';
import { easeOut, prog } from '../animations/motion';
import { s } from '../config/timeline';

const MONTAGE = [PHOTO.vodunDancers, PHOTO.ganvieMarket, PHOTO.pottery, PHOTO.somba, PHOTO.corniche];

const UrlPill: React.FC<{ at: number; size?: number; style?: React.CSSProperties }> = ({ at, size = 66, style }) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const p = prog(frame, at, 22, easeOut);
  return (
    <div style={{ position: 'absolute', opacity: p, transform: `translateY(${(1 - p) * 30 * u}px) scale(${0.96 + 0.04 * p})`, padding: `${20 * u}px ${52 * u}px`, borderRadius: 999,
      background: 'linear-gradient(135deg,#E0BF73,#B19760)', color: COLORS.noir, fontFamily: FONTS.sans, fontWeight: 600, fontSize: size * u, letterSpacing: '0.02em',
      boxShadow: '0 20px 80px rgba(196,154,69,.35), 0 0 0 1px rgba(255,236,190,.4) inset', whiteSpace: 'nowrap', ...style }}>
      {BRAND.url}
    </div>
  );
};

/** SCÈNE 5 — CONVERSION (52,4 → 75 s). Temps locaux T = secondes − 52,4. */
export const Scene5: React.FC = () => {
  const frame = useCurrentFrame();
  const { u, isV, width } = useU();
  const center = (w: number) => (width - w * u) / 2;
  const fadeEnd = 1 - prog(frame, s(21.9), s(0.7));

  return (
    <AbsoluteFill style={{ background: '#000' }}>
      {/* a · montage « votre établissement mérite d'être découvert » */}
      <Sequence from={0} durationInFrames={s(3.1)}>
        {MONTAGE.map((p, i) => (
          <Sequence key={i} from={Math.round(i * 0.56 * 30)} durationInFrames={Math.round(0.9 * 30)}>
            <Shot {...p} dur={Math.round(0.9 * 30)} zoom={[1.08, 1.22]} panX={[i % 2 ? 4 : -4, i % 2 ? -4 : 4]} fadeIn={5} fadeOut={5} focus="50% 50%" />
          </Sequence>
        ))}
        <Scrim from="full" strength={0.22} />
        <Scrim from="bottom" strength={0.75} />
        <Title text={COPY.s5.merit} at={s(0.1)} until={s(2.95)} size={isV ? 92 : 92} weight={600}
          style={isV ? { bottom: 330 * u, left: 80 * u, right: 80 * u } : { bottom: 190 * u, left: 140 * u, width: 1100 * u, textAlign: 'left' }} align={isV ? 'center' : 'left'} stagger={3} />
      </Sequence>

      {/* b · appel à l'action */}
      <Sequence from={s(2.8)} durationInFrames={s(4.4)}>
        <AbsoluteFill>
          <Shot {...(isV ? PHOTO.grandPopoSunset : PHOTO.bouche)} dur={s(4.4)} zoom={[1.05, 1.15]} dim={0.55} fadeIn={10} fadeOut={10} grade="blur(6px) saturate(1.1) sepia(0.15) brightness(0.8)" focus="50% 55%" />
          <Scrim from="full" strength={0.35} />
          <GoldDust count={26} opacity={0.7} />
          <Title text={COPY.s5.cta} at={s(0.1)} until={s(4.3)} size={isV ? 112 : 104} weight={700} caps={false} spacing={0.01}
            style={isV ? { top: 620 * u, left: 70 * u, right: 70 * u } : { top: 200 * u, left: 160 * u, right: 160 * u }} stagger={4} />
          <GoldRule at={s(1.0)} width={isV ? 560 : 700} style={{ top: (isV ? 1180 : 520) * u, left: center(isV ? 560 : 700) }} />
          <UrlPill at={s(1.5)} size={isV ? 68 : 70} style={{ top: (isV ? 1270 : 600) * u, left: 0, right: 0, margin: '0 auto', width: 'fit-content' }} />
          <Title text={COPY.s5.path} at={s(2.4)} until={s(4.3)} size={isV ? 40 : 38} font="sans" weight={400}
            style={{ top: (isV ? 1460 : 770) * u, left: 60 * u, right: 60 * u }} stagger={2} />
          <Title text={COPY.s5.launchNote} at={s(3.0)} until={s(4.3)} size={isV ? 28 : 28} font="sans" weight={300 as 400} color={COLORS.or}
            style={{ top: (isV ? 1545 : 850) * u, left: 60 * u, right: 60 * u, letterSpacing: '0.08em' }} stagger={2} />
        </AbsoluteFill>
      </Sequence>

      {/* c · écran final (reste à l'écran jusqu'à la fin) */}
      <Sequence from={s(7.0)}>
        <AbsoluteFill style={{ opacity: fadeEnd }}>
          <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 38%, #3a2a1c 0%, ${COLORS.noir} 58%, #0a0807 100%)`, opacity: prog(frame - s(7.0), 0, 16) }} />
          <GoldDust count={44} opacity={0.8} />
          <LogoReveal at={s(0.15)} width={isV ? 860 : 820} style={{ left: center(isV ? 860 : 820), top: (isV ? 560 : 170) * u }} />
          <Title text={BRAND.nameCaps} at={s(0.9)} until={s(15.9)} size={isV ? 74 : 70} weight={600} spacing={0.2}
            style={{ top: (isV ? 900 : 460) * u, left: 0, right: 0, paddingLeft: '0.2em' }} stagger={4} />
          <GoldRule at={s(1.6)} width={isV ? 620 : 640} style={{ top: (isV ? 1020 : 575) * u, left: center(isV ? 620 : 640) }} />
          <Title text={BRAND.slogan} at={s(1.4)} until={s(15.9)} size={isV ? 62 : 58} italic weight={400}
            style={{ top: (isV ? 1070 : 610) * u, left: 60 * u, right: 60 * u }} stagger={3} />
          <Title text={BRAND.accroche} at={s(3.8)} until={s(15.9)} size={isV ? 70 : 62} weight={600}
            style={{ top: (isV ? 1260 : 720) * u, left: 60 * u, right: 60 * u }} stagger={4} />
          <Title text={BRAND.signature} at={s(4.9)} until={s(15.9)} size={isV ? 70 : 62} italic weight={400} color={COLORS.or}
            style={{ top: (isV ? 1360 : 800) * u, left: 60 * u, right: 60 * u }} stagger={4} />
          <UrlPill at={s(2.6)} size={isV ? 54 : 52} style={{ top: (isV ? 1560 : 920) * u, left: 0, right: 0, margin: '0 auto', width: 'fit-content' }} />
        </AbsoluteFill>
      </Sequence>
    </AbsoluteFill>
  );
};
