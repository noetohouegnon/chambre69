import React from 'react';
import { AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { Scrim, useU } from '../components/Cinema';
import { Chip, Title } from '../components/Text';
import { Callout, Phone } from '../components/Phone';
import { GoldDust, LogoReveal } from '../components/Brand';
import { Shot } from '../components/Shot';
import { LOGO, PHOTO, SCREEN } from '../config/assets';
import { COLORS, FONTS } from '../config/brand';
import { COPY } from '../config/copy';
import { easeOut, prog } from '../animations/motion';
import { s } from '../config/timeline';

// Photos des 8 catégories de l'annuaire (ordre = COPY.s4.categories)
const CAT_PHOTOS = [PHOTO.pool, PHOTO.cars, PHOTO.ganvieStilt, PHOTO.portAerial, PHOTO.palace, PHOTO.streetFood, PHOTO.jazz, PHOTO.vodunActivities];
// moment d'apparition de chaque tuile (T = s − 27,84), calé sur « Hébergement, transport, restauration, loisirs, bien-être… »
const CAT_AT = [5.4, 6.3, 8.3, 9.4, 9.7, 7.2, 10.0, 9.1];

const Background: React.FC = () => (
  <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 35%, #2b2018 0%, ${COLORS.noir} 55%, #0b0907 100%)` }} />
);

const HeaderLogo: React.FC<{ at: number; until: number }> = ({ at, until }) => {
  const frame = useCurrentFrame();
  const { u, isV } = useU();
  const p = prog(frame, at, 18) * (1 - prog(frame, until - 8, 8));
  const w = 300 * u;
  return (
    <Img src={staticFile(LOGO)} style={{ position: 'absolute', width: w, top: (isV ? 84 : 56) * u, left: isV ? (1080 - w) / 2 : 140 * u, opacity: p, transform: `translateY(${(1 - p) * -16 * u}px)`, filter: 'drop-shadow(0 0 14px rgba(196,154,69,.4))' }} />
  );
};

const CategoryWall: React.FC<{ at: number; until: number }> = ({ at, until }) => {
  const frame = useCurrentFrame();
  const { u, isV } = useU();
  const cols = isV ? 2 : 4;
  const gap = 22 * u;
  const gridW = isV ? 940 * u : 1640 * u;
  const tileW = (gridW - gap * (cols - 1)) / cols;
  const tileH = isV ? 330 * u : 400 * u;
  const left = isV ? (1080 * u - gridW) / 2 : 140 * u;
  const top = isV ? 300 * u : 150 * u;
  const dim = prog(frame, s(10.0), 14);
  const out = 1 - prog(frame, until - 10, 10);
  if (frame < at - 1) return null;
  return (
    <AbsoluteFill style={{ opacity: out }}>
      {CAT_PHOTOS.map((ph, i) => {
        const p = prog(frame, s(CAT_AT[i]) - at, 20, easeOut);
        const col = i % cols;
        const row = Math.floor(i / cols);
        return (
          <div key={i} style={{ position: 'absolute', left: left + col * (tileW + gap), top: top + row * (tileH + gap), width: tileW, height: tileH, borderRadius: 26 * u, overflow: 'hidden',
            opacity: p * (1 - 0.78 * dim), transform: `translateY(${(1 - p) * 50 * u}px) scale(${0.94 + 0.06 * p})`, filter: `blur(${(1 - p) * 8 + dim * 4}px)`,
            border: `${1.5 * u}px solid rgba(196,154,69,.6)`, boxShadow: '0 24px 70px rgba(0,0,0,.5)' }}>
            <Img src={staticFile(ph.src)} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1.04 + 0.06 * Math.min(1, (frame - (s(CAT_AT[i]) - at)) / 120)})`, filter: 'contrast(1.06) saturate(1.1) sepia(.1) brightness(.9)' }} />
            <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(0deg, rgba(10,8,6,.88) 0%, rgba(10,8,6,0) 62%)' }} />
            <div style={{ position: 'absolute', left: 22 * u, bottom: 20 * u, right: 18 * u }}>
              <div style={{ fontFamily: FONTS.sans, fontSize: 18 * u, letterSpacing: '0.3em', color: COLORS.or, fontWeight: 600 }}>{String(i + 1).padStart(2, '0')}</div>
              <div style={{ fontFamily: FONTS.serif, fontSize: (isV ? 36 : 34) * u, fontWeight: 600, color: COLORS.creme, lineHeight: 1.1, marginTop: 6 * u }}>{COPY.s4.categories[i]}</div>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

/** SCÈNE 4 — DÉCOUVRIR WELCOME TO BENIN (27,84 → 52,4 s). Temps locaux T = secondes − 27,84. */
export const Scene4: React.FC = () => {
  const { u, isV } = useU();
  const phoneW = isV ? 540 : 420;
  const phonePos: React.CSSProperties = isV ? { left: (1080 * u - (phoneW + 28) * u) / 2, top: 560 * u } : { left: 1170 * u, top: 62 * u };
  const tTop: React.CSSProperties = isV ? { top: 190 * u, left: 80 * u, right: 80 * u } : { top: '30%', left: 140 * u, width: 820 * u, textAlign: 'left' };
  const al = isV ? 'center' : 'left';
  const chipRow: React.CSSProperties = isV ? { top: 430 * u, left: 0, right: 0, justifyContent: 'center' } : { top: '60%', left: 140 * u };

  return (
    <AbsoluteFill>
      <Background />
      <GoldDust count={30} opacity={0.55} />

      {/* A · révélation du logo */}
      <Sequence from={0} durationInFrames={s(2.7)}>
        <LogoReveal at={s(0.05)} width={isV ? 820 : 760} style={{ left: isV ? (1080 * u - 820 * u) / 2 : (1920 * u - 760 * u) / 2, top: isV ? 640 * u : 330 * u }} />
        <Title text={COPY.s4.discover} at={s(0.5)} until={s(2.6)} size={isV ? 84 : 78} weight={600} style={{ top: isV ? 940 * u : 650 * u, left: 60 * u, right: 60 * u }} stagger={4} />
      </Sequence>

      <HeaderLogo at={s(2.6)} until={s(12.2)} />
      <HeaderLogo at={s(17.0)} until={s(25.1)} />

      {/* B · le magazine-pays et l'annuaire marchand */}
      <Title text={COPY.s4.magazine} at={s(2.6)} until={s(5.35)} size={isV ? 70 : 72} weight={600} style={isV ? { ...tTop, top: 250 * u } : tTop} align={al} />
      <Phone width={phoneW} at={s(2.5)} until={s(5.6)} style={phonePos}
        screens={[{ src: SCREEN.home0, at: s(2.5) }, { src: SCREEN.home3, at: s(4.0) }]} />

      {/* C · les huit catégories */}
      <CategoryWall at={s(5.2)} until={s(12.2)} />
      <Title text={COPY.s4.place} at={s(10.0)} until={s(12.0)} size={isV ? 110 : 112} italic weight={400}
        style={{ top: isV ? '44%' : '40%', left: 60 * u, right: 60 * u, textShadow: '0 4px 60px rgba(0,0,0,.9)' }} />

      {/* D · gratuit, offre de lancement, badge vérifié */}
      <Title text={COPY.s4.free} at={s(12.2)} until={s(17.4)} size={isV ? 70 : 66} weight={600} style={isV ? { ...tTop, top: 240 * u } : tTop} align={al} />
      <Phone width={phoneW} at={s(12.1)} until={s(17.6)} style={phonePos}
        screens={[{ src: SCREEN.tarifs0, at: s(12.1) }, { src: SCREEN.tarifs1, at: s(13.9) }, { src: SCREEN.tarifs2, at: s(15.6) }]} />
      <div style={{ position: 'absolute', display: 'flex', ...(isV ? { top: 430 * u, left: 0, right: 0, justifyContent: 'center' } : { top: '64%', left: 140 * u }) }}>
        <Chip text={COPY.s4.launch} at={s(13.0)} until={s(17.3)} gold size={26} />
      </div>
      <Callout text="Badge « Vérifié »" sub="Attribué après contrôle par l’équipe" at={s(13.5)} until={s(17.4)}
        style={isV ? { left: 90 * u, bottom: 150 * u } : { left: 140 * u, bottom: 150 * u }} />

      {/* E · visibilité et contact direct */}
      <div style={{ position: 'absolute', display: 'flex', gap: 18 * u, ...(isV ? { top: 255 * u, left: 0, right: 0, justifyContent: 'center' } : { top: '34%', left: 140 * u }) }}>
        {COPY.s4.audiences.map((a, i) => (
          <Chip key={a} text={a} at={s(17.5 + i * 0.95)} until={s(24.9)} size={isV ? 34 : 36} />
        ))}
      </div>
      <Title text="Faites découvrir votre savoir-faire." at={s(20.5)} until={s(24.9)} size={isV ? 70 : 68} italic weight={400}
        style={isV ? { top: 380 * u, left: 80 * u, right: 80 * u } : { ...tTop, top: '46%' }} align={al} />
      <Phone width={phoneW} at={s(17.0)} until={s(25.1)} style={phonePos} tilt={4}
        screens={[{ src: SCREEN.home6, at: s(17.0) }, { src: SCREEN.fiche1, at: s(19.0), y: 0 }, { src: SCREEN.fiche0, at: s(21.6) }]} />
      <Callout text={COPY.s4.direct} sub="WhatsApp · appel direct à l’établissement" at={s(20.0)} until={s(25.0)} icon="☎"
        style={isV ? { left: 70 * u, bottom: 120 * u } : { left: 140 * u, bottom: 150 * u }} />
    </AbsoluteFill>
  );
};
