import React from 'react';
import { AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { useU } from '../components/Cinema';
import { Chip, SyncTitle } from '../components/Text';
import { ScrollPhone, SCROLL, phoneBox } from '../components/ScrollPhone';
import { GoldDust, LogoReveal } from '../components/Brand';
import { LOGO, PHOTO, SCREEN } from '../config/assets';
import { COLORS, FONTS } from '../config/brand';
import { easeOut, prog } from '../animations/motion';
import { OVERLAP, SCENES, cue, local, s, word } from '../config/timeline';

const Background: React.FC = () => (
  <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 35%, #2b2018 0%, ${COLORS.noir} 55%, #0b0907 100%)` }} />
);

const HeaderLogo: React.FC<{ at: number; until: number }> = ({ at, until }) => {
  const frame = useCurrentFrame();
  const { u, isV } = useU();
  const p = isV ? 0 : prog(frame, at, 18) * (1 - prog(frame, until - 8, 8));
  const w = 300 * u;
  return <Img src={staticFile(LOGO)} style={{ position: 'absolute', width: w, top: 56 * u, left: 140 * u, opacity: p, filter: 'drop-shadow(0 0 14px rgba(196,154,69,.4))' }} />;
};

/** Les catégories annoncées par la voix : une tuile par mot dit (hébergement, transport, restauration, loisirs, bien-être). */
const CategoryWall: React.FC<{ start: number; hide: number }> = ({ start, hide }) => {
  const frame = useCurrentFrame();
  const { u, isV } = useU();
  const L = local(start);
  const items = [
    { w: 'hébergement', label: 'Hébergement', ph: PHOTO.pool },
    { w: 'transport', label: 'Transport & Location de véhicules', ph: PHOTO.cars },
    { w: 'restauration', label: 'Restaurants', ph: PHOTO.streetFood },
    { w: 'loisirs', label: 'Attraits touristiques & Activités', ph: PHOTO.ganvieStilt },
    { w: 'bien-être', label: 'Sport & Bien-être', ph: PHOTO.vodunActivities },
  ];
  const gap = 22 * u;
  const pos = (i: number) => {
    if (isV) {
      const w = 470 * u, h = 330 * u;
      return [[55, 160], [555, 160], [55, 512], [555, 512], [55, 864]].map(([x, y], k) => ({ x: x * u, y: y * u, w: k === 4 ? 970 * u : w, h }))[i];
    }
    const w = (1640 * u - gap * 4) / 5, h = 520 * u;
    return { x: 140 * u + i * (w + gap), y: 170 * u, w, h };
  };
  const dim = prog(frame, L(cue('s_place').start - 0.05), 12);
  const out = 1 - prog(frame, L(hide) - 10, 10);
  return (
    <AbsoluteFill style={{ opacity: out }}>
      {items.map((it, i) => {
        const p = prog(frame, L(word(it.w)) - 4, 18, easeOut);
        const g = pos(i);
        return (
          <div key={i} style={{ position: 'absolute', left: g.x, top: g.y, width: g.w, height: g.h, borderRadius: 26 * u, overflow: 'hidden', opacity: p * (1 - 0.7 * dim),
            transform: `translateY(${(1 - p) * 46 * u}px) scale(${0.94 + 0.06 * p})`, filter: `blur(${(1 - p) * 8 + dim * 3}px)`, border: `${1.5 * u}px solid rgba(196,154,69,.6)`, boxShadow: '0 24px 70px rgba(0,0,0,.5)' }}>
            <Img src={staticFile(it.ph.src)} style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'contrast(1.06) saturate(1.1) sepia(.1) brightness(.92)' }} />
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(0deg, rgba(10,8,6,.9) 0%, rgba(10,8,6,0) 60%)' }} />
            <div style={{ position: 'absolute', left: 24 * u, bottom: 22 * u, right: 18 * u, fontFamily: FONTS.serif, fontWeight: 600, fontSize: (isV ? 38 : 32) * u, color: COLORS.creme, lineHeight: 1.1 }}>{it.label}</div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

/**
 * SCÈNE 4 — présentation de la plateforme. Chaque élément affiché correspond à ce qui est dit à cet instant.
 * Captures d'écran RÉELLES du site, jamais recouvertes par du texte.
 */
export const Scene4: React.FC = () => {
  const { u, isV } = useU();
  const start = SCENES[3].start;
  const L = local(start);
  const end = SCENES[3].end + OVERLAP;
  const cD = cue('s_decouvrez'), cM = cue('s_magazine'), cC = cue('s_categories'), cR = cue('s_rejoignez'), cU = cue('s_publics');
  const phoneW = isV ? 470 : 380;                 // largeur de l'ÉCRAN
  const pb = phoneBox(phoneW);
  const phoneX = isV ? (1080 - pb.outerW) / 2 : 1400 - pb.outerW / 2;
  const phoneY = isV ? 130 : (1080 - pb.outerH) / 2;
  const txt: React.CSSProperties = isV ? { top: 1330 * u, left: 70 * u, right: 70 * u } : { top: '34%', left: 140 * u, width: 840 * u, textAlign: 'left' };
  const al = isV ? 'center' : 'left';
  const chips = (top: number, htop: string): React.CSSProperties => ({ position: 'absolute', display: 'flex', gap: 16 * u, ...(isV ? { top: top * u, left: 0, right: 0, justifyContent: 'center' } : { top: htop, left: 140 * u }) });

  return (
    <AbsoluteFill>
      <Background />
      <GoldDust count={26} opacity={0.5} />
      <HeaderLogo at={L(cM.start - 0.25)} until={L(cU.end + 0.4)} />

      {/* A · « Découvrez Welcome to benin. » */}
      <Sequence from={L(cD.start - 0.1)} durationInFrames={s(cM.start + 0.1) - s(cD.start - 0.1)}>
        <LogoReveal at={s(0.1)} width={isV ? 820 : 760} style={{ left: isV ? (1080 * u - 820 * u) / 2 : (1920 * u - 760 * u) / 2, top: isV ? 640 * u : 330 * u }} />
      </Sequence>
      <SyncTitle id="s_decouvrez" text="Découvrez Welcome to benin." sceneStart={start} until={cM.start + 0.05} size={isV ? 82 : 78}
        style={{ top: isV ? 950 * u : 660 * u, left: 60 * u, right: 60 * u }} />

      {/* B · « Le magazine-pays et l'annuaire marchand du Bénin. » */}
      <ScrollPhone page="home" width={phoneW} left={phoneX} top={phoneY} sceneStart={start} at={cM.start - 0.25} until={cC.start + 0.1}
        keys={[{ t: cM.start - 0.25, y: SCROLL.home.top }, { t: word('lannuaire') - 0.3, y: SCROLL.home.top }, { t: word('lannuaire') + 0.9, y: SCROLL.home.portes }]} />
      <SyncTitle id="s_magazine" text="Le magazine-pays et l’annuaire marchand du Bénin." sceneStart={start} until={cC.start} size={isV ? 68 : 70} style={txt} align={al} />

      {/* C · « Hébergement, transport, restauration, loisirs, bien-être… Votre activité a sa place. » */}
      <CategoryWall start={start} hide={cR.start} />
      <SyncTitle id="s_place" text="Votre activité a sa place." sceneStart={start} until={cR.start - 0.02} size={isV ? 100 : 104} italic weight={400}
        style={isV ? { top: 1290 * u, left: 60 * u, right: 60 * u } : { top: 800 * u, left: 0, right: 0 }} />

      {/* D · « Rejoignez l'annuaire, et faites-vous référencer gratuitement, après vérification de votre établissement. » */}
      <ScrollPhone page="tarifs" width={phoneW} left={phoneX} top={phoneY} sceneStart={start} at={cR.start - 0.1} until={cU.start + 0.1}
        keys={[{ t: cR.start - 0.1, y: SCROLL.tarifs.top }, { t: word('faites-vous') - 0.5, y: SCROLL.tarifs.top }, { t: word('faites-vous') + 0.6, y: SCROLL.tarifs.gratuit },
          { t: word('après') - 0.3, y: SCROLL.tarifs.gratuit }, { t: word('après') + 0.9, y: SCROLL.tarifs.inclus }]} />
      <SyncTitle id="s_rejoignez" text="Rejoignez l’annuaire." range={[0, 2]} sceneStart={start} until={word('faites-vous') - 0.02} size={isV ? 74 : 68} style={txt} align={al} />
      <SyncTitle id="s_rejoignez" text="Faites-vous référencer gratuitement" range={[3, 6]} sceneStart={start} until={word('après') - 0.02} size={isV ? 74 : 68} style={txt} align={al} />
      <SyncTitle id="s_rejoignez" text="Après vérification de votre établissement." range={[6, 11]} sceneStart={start} until={cU.start - 0.02} size={isV ? 74 : 68} style={txt} align={al} />
      <div style={chips(1580, '62%')}>
        <Chip text="OFFRE DE LANCEMENT" at={L(word('gratuitement'))} until={L(cU.start - 0.02)} gold size={26} />
        <Chip text="✓ Vérifié" at={L(word('vérification'))} until={L(cU.start - 0.02)} size={26} />
      </div>

      {/* E · « Voyageurs, diaspora, investisseurs… faites découvrir votre savoir-faire à ceux qui préparent leur venue au Bénin. » */}
      <ScrollPhone page="transport" width={phoneW} left={phoneX} top={phoneY} sceneStart={start} at={cU.start - 0.1} until={end}
        keys={[{ t: cU.start - 0.1, y: SCROLL.transport.top }, { t: word('diaspora') - 0.2, y: SCROLL.transport.top }, { t: word('diaspora') + 1.0, y: SCROLL.transport.fiche }]} />
      <div style={chips(1330, '34%')}>
        <Chip text="Voyageurs" at={L(word('voyageurs')) - 3} size={34} />
        <Chip text="Diaspora" at={L(word('diaspora')) - 3} size={34} />
        <Chip text="Investisseurs" at={L(word('investisseurs')) - 3} size={34} />
      </div>
      <SyncTitle id="s_publics" text="Faites découvrir votre savoir-faire" range={[3, 7]} sceneStart={start} until={word('à') - 0.02} size={isV ? 66 : 64} italic weight={400}
        style={isV ? { top: 1450 * u, left: 70 * u, right: 70 * u } : { ...txt, top: '48%' }} align={al} />
      <SyncTitle id="s_publics" text="à ceux qui préparent leur venue au Bénin." range={[7, 15]} sceneStart={start} until={end - 0.1} size={isV ? 66 : 64} italic weight={400}
        style={isV ? { top: 1450 * u, left: 70 * u, right: 70 * u } : { ...txt, top: '48%' }} align={al} />
    </AbsoluteFill>
  );
};
