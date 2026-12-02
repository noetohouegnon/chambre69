import React from 'react';
import { AbsoluteFill, Sequence, useCurrentFrame } from 'remotion';
import { Scrim, useU } from '../components/Cinema';
import { SyncTitle, Title } from '../components/Text';
import { GoldDust, LogoReveal } from '../components/Brand';
import { Shot } from '../components/Shot';
import { CLIP, PHOTO } from '../config/assets';
import { BRAND, COLORS, FONTS } from '../config/brand';
import { easeOut, prog } from '../animations/motion';
import { SCENES, TOTAL_SECONDS, cue, local, s, word } from '../config/timeline';


export const UrlPill: React.FC<{ at: number; until: number; size: number; style?: React.CSSProperties }> = ({ at, until, size, style }) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const p = prog(frame, at, 20, easeOut) * (1 - prog(frame, until - 8, 8));
  if (p <= 0) return null;
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, margin: '0 auto', width: 'fit-content', opacity: p, transform: `translateY(${(1 - p) * 26 * u}px)`, padding: `${20 * u}px ${52 * u}px`, borderRadius: 999,
      background: 'linear-gradient(135deg,#E0BF73,#B19760)', color: COLORS.noir, fontFamily: FONTS.sans, fontWeight: 600, fontSize: size * u, letterSpacing: '0.02em',
      boxShadow: '0 20px 80px rgba(196,154,69,.35), 0 0 0 1px rgba(255,236,190,.4) inset', whiteSpace: 'nowrap', ...style }}>
      {BRAND.url}
    </div>
  );
};

const Insta: React.FC<{ s: number }> = ({ s: sz }) => (
  <svg width={sz} height={sz} viewBox="0 0 24 24" fill="none" stroke={COLORS.creme} strokeWidth="1.8"><rect x="3" y="3" width="18" height="18" rx="5.5" /><circle cx="12" cy="12" r="4.2" /><circle cx="17.3" cy="6.7" r="1" fill={COLORS.creme} stroke="none" /></svg>
);
const Fb: React.FC<{ s: number }> = ({ s: sz }) => (
  <svg width={sz} height={sz} viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="5.5" fill="none" stroke={COLORS.creme} strokeWidth="1.8" /><path d="M13.2 20v-6.5h2.3l.4-2.7h-2.7V9.2c0-.8.3-1.3 1.4-1.3H16V5.5c-.3 0-1.1-.1-2.1-.1-2.1 0-3.5 1.3-3.5 3.6v2h-2.4v2.7h2.4V20z" fill={COLORS.creme} /></svg>
);
/** Comptes réels de Welcome to benin (pied de page du site) : Instagram @welcome.tobenin et page Facebook « Welcome to Benin ». */
export const Socials: React.FC<{ at: number; y: number }> = ({ at, y }) => {
  const frame = useCurrentFrame();
  const { u, isV } = useU();
  const p = prog(frame, at, 20, easeOut);
  if (p <= 0) return null;
  const item = (icon: React.ReactNode, label: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 * u }}>{icon}<span>{label}</span></div>
  );
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: y, display: 'flex', flexDirection: isV ? 'column' : 'row', alignItems: 'center', justifyContent: 'center', gap: (isV ? 22 : 70) * u,
      opacity: p, transform: `translateY(${(1 - p) * 20 * u}px)`, color: COLORS.creme, fontFamily: FONTS.sans, fontWeight: 400, fontSize: 48 * u, letterSpacing: '0.02em' }}>
      {item(<Insta s={56 * u} />, '@welcome.tobenin')}
      {item(<Fb s={56 * u} />, 'Welcome to Benin')}
    </div>
  );
};

/**
 * SCÈNE 5 — appel à l'action, puis écran final volontairement sobre :
 * logo + une seule ligne de texte à la fois + adresse. Chaque ligne apparaît quand elle est dite.
 */
export const Scene5: React.FC = () => {
  const frame = useCurrentFrame();
  const { u, isV, width } = useU();
  const start = SCENES[4].start;
  const L = local(start);
  const total = TOTAL_SECONDS;
  const cU = cue('s_url'), cW = cue('s_welcome'), cS = cue('s_slogan');
  const fadeEnd = 1 - prog(frame, L(total - 0.7), s(0.7));
  const urlWord = word('welcometobenincom');

  // a · « Votre établissement mérite d'être découvert. » : portraits de professionnelles + culture du Bénin
  const MONTAGE = [
    { src: isV ? CLIP.manager.v : CLIP.manager.h, kind: 'video' as const },
    { src: isV ? CLIP.cafe.v : CLIP.cafe.h, kind: 'video' as const },
    { src: isV ? CLIP.portrait.v : CLIP.portrait.h, kind: 'video' as const },
    { ...(isV ? PHOTO.vodunProcession : PHOTO.vodunDancers), kind: 'image' as const },
    { ...PHOTO.pottery, kind: 'image' as const },
  ];
  const montageEnd = cU.start + 0.05;
  const per = (s(montageEnd) - s(start)) / MONTAGE.length;
  // end card : texte
  const P = isV ? 940 : 600;

  return (
    <AbsoluteFill style={{ background: '#000' }}>
      <Sequence from={0} durationInFrames={s(montageEnd) - s(start)}>
        {MONTAGE.map((p, i) => (
          <Sequence key={i} from={Math.round(i * per)} durationInFrames={Math.round(per + 5)}>
            <Shot {...p} mode="cover" dur={Math.round(per + 5)} zoom={p.kind === 'video' ? [1.0, 1.06] : [1.04, 1.14]} fadeIn={5} fadeOut={5} />
          </Sequence>
        ))}
        <Scrim from="full" strength={0.2} />
        <Scrim from="bottom" strength={0.8} />
      </Sequence>
      <SyncTitle id="s_merite" text="Votre établissement mérite d’être découvert." sceneStart={start} until={montageEnd}
        size={isV ? 92 : 92} weight={600} style={isV ? { bottom: 330 * u, left: 80 * u, right: 80 * u } : { bottom: 190 * u, left: 140 * u, width: 1100 * u, textAlign: 'left' }} align={isV ? 'center' : 'left'} />

      {/* b · « Faites-vous référencer gratuitement sur welcometobenin.com. » */}
      <Sequence from={L(cU.start - 0.1)} durationInFrames={s(cW.start + 0.1) - s(cU.start - 0.1)}>
        <AbsoluteFill>
          <Shot {...(isV ? PHOTO.grandPopoSunset : PHOTO.bouche)} dur={s(cW.start + 0.1) - s(cU.start - 0.1)} zoom={[1.03, 1.1]} dim={0.55} fadeIn={10} fadeOut={10}
            grade="blur(6px) saturate(1.1) sepia(0.15) brightness(0.8)" focus="50% 55%" />
          <Scrim from="full" strength={0.35} />
          <GoldDust count={20} opacity={0.6} />
        </AbsoluteFill>
      </Sequence>
      <SyncTitle id="s_url" text="Faites-vous référencer gratuitement" range={[0, 3]} sceneStart={start} until={cW.start - 0.05} size={isV ? 96 : 96} weight={700}
        style={isV ? { top: 600 * u, left: 70 * u, right: 70 * u } : { top: 230 * u, left: 160 * u, right: 160 * u }} />
      <UrlPill at={L(urlWord - 0.15)} until={L(cW.start - 0.05)} size={isV ? 68 : 70} style={{ top: (isV ? 1090 : 520) * u }} />
      <Title text={'Espace professionnel → Référencer mon établissement'} at={L(urlWord + 0.3)} until={L(cW.start - 0.05)} size={isV ? 38 : 36} font="sans" weight={400}
        style={{ top: (isV ? 1270 : 690) * u, left: 60 * u, right: 60 * u }} stagger={2} />

      {/* c · écran final sobre */}
      <Sequence from={L(cW.start - 0.1)}>
        <AbsoluteFill style={{ opacity: fadeEnd }}>
          <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 40%, #3a2a1c 0%, ${COLORS.noir} 58%, #0a0807 100%)`, opacity: prog(frame - L(cW.start - 0.1), 0, 16) }} />
          <GoldDust count={34} opacity={0.7} />
          <LogoReveal at={s(0.15)} width={isV ? 860 : 780} style={{ left: (width - (isV ? 860 : 780) * u) / 2, top: (isV ? 520 : 200) * u }} />
        </AbsoluteFill>
      </Sequence>
      <div style={{ position: 'absolute', inset: 0, opacity: fadeEnd }}>
        <SyncTitle id="s_slogan" text="L’annuaire qui fait la différence." sceneStart={start} until={total} size={isV ? 62 : 58} italic weight={400}
          style={{ top: P * u, left: 60 * u, right: 60 * u }} />
        <UrlPill at={L(cS.start + 0.2)} until={s(total - start) + 5} size={isV ? 54 : 52} style={{ top: (isV ? 1130 : 760) * u }} />
        <Socials at={L(cS.end + 0.3)} y={(isV ? 1330 : 900) * u} />
      </div>
    </AbsoluteFill>
  );
};
