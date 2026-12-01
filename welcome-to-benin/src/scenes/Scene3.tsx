import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Shot } from '../components/Shot';
import { Scrim, useU } from '../components/Cinema';
import { Title } from '../components/Text';
import { GoldDust } from '../components/Brand';
import { PHOTO } from '../config/assets';
import { COLORS, FONTS } from '../config/brand';
import { COPY } from '../config/copy';
import { easeInOut, easeOut, prog } from '../animations/motion';
import { s } from '../config/timeline';

const Magnifier: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={COLORS.creme} strokeWidth="2" strokeLinecap="round">
    <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
  </svg>
);

/** SCÈNE 3 — LE BESOIN DE VISIBILITÉ (20,4 → 27,84 s). Recherche générique d'un voyageur ; temps locaux = secondes − 20,4. */
export const Scene3: React.FC = () => {
  const frame = useCurrentFrame();
  const { u, isV } = useU();

  // zone de l'interface « recherche »
  const ui = isV ? { left: 110 * u, top: 250 * u, w: 860 * u } : { left: 1010 * u, top: 150 * u, w: 770 * u };
  const barH = 116 * u;
  const rowH = 128 * u;
  const gap = 24 * u;
  const rowY = (i: number) => ui.top + barH + 44 * u + i * (rowH + gap);

  // saisie des recherches (cycle de 1,5 s)
  const cyc = s(1.5);
  const cf = Math.max(0, frame - s(0.3));
  const k = Math.min(COPY.s3.searches.length - 1, Math.floor(cf / cyc));
  const lf = cf - k * cyc;
  const str = COPY.s3.searches[k];
  const shown = str.slice(0, Math.floor(prog(lf, 0, s(0.9), easeOut) * str.length));
  const caret = Math.floor(frame / 10) % 2 === 0 ? '▏' : ' ';

  // « vous » remonte en tête à T=3,7 s
  const mv = prog(frame, s(3.7), s(1.0), easeInOut);
  const youGlow = prog(frame, s(3.7), s(0.8));
  const others = [0, 1, 2];
  const bgIn = prog(frame, 0, 20);

  const tbox: React.CSSProperties = isV
    ? { top: 1260 * u, left: 90 * u, right: 90 * u }
    : { top: '34%', left: 140 * u, width: 780 * u, textAlign: 'left' };
  const al = isV ? 'center' : 'left';

  const Skeleton: React.FC<{ y: number; i: number; opacity?: number }> = ({ y, i, opacity = 0.5 }) => (
    <div style={{ position: 'absolute', left: ui.left, top: y, width: ui.w, height: rowH, borderRadius: 26 * u, display: 'flex', alignItems: 'center', gap: 26 * u,
      padding: `0 ${26 * u}px`, background: 'rgba(245,240,230,.07)', border: '1px solid rgba(245,240,230,.14)', backdropFilter: 'blur(8px)',
      opacity: opacity * prog(frame, s(0.5 + i * 0.18), 14) }}>
      <div style={{ width: 84 * u, height: 84 * u, borderRadius: 18 * u, background: 'rgba(245,240,230,.14)' }} />
      <div style={{ flex: 1 }}>
        <div style={{ height: 20 * u, width: `${70 - i * 9}%`, borderRadius: 10 * u, background: 'rgba(245,240,230,.22)' }} />
        <div style={{ height: 14 * u, width: `${45 + i * 8}%`, borderRadius: 7 * u, background: 'rgba(245,240,230,.12)', marginTop: 14 * u }} />
      </div>
    </div>
  );

  return (
    <AbsoluteFill style={{ background: COLORS.noir }}>
      <AbsoluteFill style={{ filter: 'blur(12px) brightness(0.55)', transform: 'scale(1.12)', opacity: bgIn }}>
        <Shot {...PHOTO.corniche} dur={s(8)} zoom={[1.05, 1.16]} panX={[-3, 3]} fadeIn={1} fadeOut={1} focus="50% 50%" />
      </AbsoluteFill>
      <Scrim from="full" strength={0.45} />
      <GoldDust count={24} opacity={0.5} />

      {/* barre de recherche (générique, sans marque) */}
      <div style={{ position: 'absolute', left: ui.left, top: ui.top, width: ui.w, height: barH, borderRadius: barH / 2, display: 'flex', alignItems: 'center', gap: 24 * u,
        padding: `0 ${40 * u}px`, background: 'rgba(245,240,230,.12)', border: '1.5px solid rgba(245,240,230,.38)', backdropFilter: 'blur(16px)',
        opacity: prog(frame, 0, 18), transform: `translateY(${(1 - prog(frame, 0, 18)) * 30 * u}px)`, boxShadow: '0 20px 80px rgba(0,0,0,.4)' }}>
        <Magnifier size={46 * u} />
        <span style={{ fontFamily: FONTS.sans, fontSize: 38 * u, color: COLORS.creme, fontWeight: 400, letterSpacing: '0.01em' }}>
          {shown}<span style={{ color: COLORS.or }}>{caret}</span>
        </span>
      </div>

      {others.map((i) => (
        <Skeleton key={i} i={i} y={rowY(i + mv)} opacity={0.55 - 0.2 * mv} />
      ))}

      {/* « Votre établissement » : d'abord noyé dans la liste, puis mis en lumière */}
      {(() => {
        const y = rowY(3 - 3 * mv);
        const op = interpolate(frame, [s(0.9), s(1.2)], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
        return (
          <div style={{ position: 'absolute', left: ui.left, top: y, width: ui.w, height: rowH, borderRadius: 26 * u, display: 'flex', alignItems: 'center', gap: 26 * u, padding: `0 ${26 * u}px`,
            opacity: op * (0.38 + 0.62 * youGlow), background: youGlow > 0 ? `linear-gradient(135deg, rgba(217,183,102,${0.22 * youGlow}), rgba(56,39,31,${0.5}))` : 'rgba(245,240,230,.07)',
            border: `${1.5 * u}px solid rgba(196,154,69,${0.25 + 0.75 * youGlow})`, boxShadow: `0 0 ${90 * youGlow * u}px rgba(196,154,69,${0.55 * youGlow})`, transform: `scale(${1 + 0.035 * youGlow})` }}>
            <div style={{ width: 84 * u, height: 84 * u, borderRadius: 18 * u, background: 'linear-gradient(135deg,#D9B766,#B19760)' }} />
            <div style={{ fontFamily: FONTS.serif, fontSize: 44 * u, fontWeight: 600, color: COLORS.creme }}>{COPY.s3.you}</div>
          </div>
        );
      })()}

      <Title text={COPY.s3.a} at={s(0.1)} until={s(3.55)} size={isV ? 76 : 74} style={tbox} align={al} stagger={3} />
      <Title text={COPY.s3.b} at={s(3.6)} until={s(7.9)} size={isV ? 78 : 74} italic weight={400} style={tbox} align={al} stagger={3} />
    </AbsoluteFill>
  );
};
