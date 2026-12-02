import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Shot } from '../components/Shot';
import { Scrim, useU } from '../components/Cinema';
import { SyncTitle } from '../components/Text';
import { GoldDust } from '../components/Brand';
import { CLIP } from '../config/assets';
import { COLORS, FONTS } from '../config/brand';
import { easeInOut, easeOut, prog } from '../animations/motion';
import { OVERLAP, SCENES, local, s, word } from '../config/timeline';

const SEARCHES = ['hébergement à Ouidah', 'restaurant à Cotonou', 'location de voiture', 'visite de Ganvié'];

const Magnifier: React.FC<{ size: number }> = ({ size }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={COLORS.creme} strokeWidth="2" strokeLinecap="round">
    <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
  </svg>
);

/**
 * SCÈNE 3 — « Et si votre établissement pouvait être plus facilement découvert ? »
 * Recherche générique (sans marque) : « Votre établissement » est noyé dans la liste, puis mis en lumière
 * à l'instant où le mot « établissement » est prononcé.
 */
export const Scene3: React.FC = () => {
  const frame = useCurrentFrame();
  const { u, isV } = useU();
  const start = SCENES[2].start;
  const L = local(start);
  const end = SCENES[2].end + OVERLAP;
  const ui = isV ? { left: 110 * u, top: 230 * u, w: 860 * u } : { left: 1010 * u, top: 150 * u, w: 770 * u };
  const barH = 116 * u, rowH = 124 * u, gap = 22 * u;
  const rowY = (i: number) => ui.top + barH + 40 * u + i * (rowH + gap);

  const cyc = s(1.1);
  const cf = Math.max(0, frame - s(0.15));
  const k = Math.min(SEARCHES.length - 1, Math.floor(cf / cyc));
  const lf = cf - k * cyc;
  const str = SEARCHES[k];
  const shown = str.slice(0, Math.floor(prog(lf, 0, s(0.7), easeOut) * str.length));
  const caret = Math.floor(frame / 10) % 2 === 0 ? '▏' : ' ';

  const hit = L(word('établissement'));
  const mv = prog(frame, hit, s(0.9), easeInOut);
  const glow = prog(frame, hit, s(0.7));
  const box: React.CSSProperties = isV ? { top: 1250 * u, left: 90 * u, right: 90 * u } : { top: '36%', left: 140 * u, width: 780 * u, textAlign: 'left' };

  const Skeleton = ({ y, i, o }: { y: number; i: number; o: number }) => (
    <div style={{ position: 'absolute', left: ui.left, top: y, width: ui.w, height: rowH, borderRadius: 26 * u, display: 'flex', alignItems: 'center', gap: 26 * u, padding: `0 ${26 * u}px`,
      background: 'rgba(245,240,230,.07)', border: '1px solid rgba(245,240,230,.14)', opacity: o * prog(frame, s(0.3 + i * 0.12), 12) }}>
      <div style={{ width: 80 * u, height: 80 * u, borderRadius: 18 * u, background: 'rgba(245,240,230,.14)' }} />
      <div style={{ flex: 1 }}>
        <div style={{ height: 20 * u, width: `${70 - i * 9}%`, borderRadius: 10 * u, background: 'rgba(245,240,230,.22)' }} />
        <div style={{ height: 14 * u, width: `${45 + i * 8}%`, borderRadius: 7 * u, background: 'rgba(245,240,230,.12)', marginTop: 14 * u }} />
      </div>
    </div>
  );

  return (
    <AbsoluteFill style={{ background: COLORS.noir }}>
      <AbsoluteFill style={{ filter: 'blur(7px) brightness(0.5)', transform: 'scale(1.06)' }}>
        <Shot src={isV ? CLIP.traveler.v : CLIP.traveler.h} kind="video" dur={s(end - start)} zoom={[1.0, 1.06]} fadeIn={1} fadeOut={1} />
      </AbsoluteFill>
      <Scrim from="full" strength={0.4} />
      <GoldDust count={20} opacity={0.5} />

      <div style={{ position: 'absolute', left: ui.left, top: ui.top, width: ui.w, height: barH, borderRadius: barH / 2, display: 'flex', alignItems: 'center', gap: 24 * u, padding: `0 ${40 * u}px`,
        background: 'rgba(245,240,230,.12)', border: '1.5px solid rgba(245,240,230,.38)', opacity: prog(frame, 0, 14), transform: `translateY(${(1 - prog(frame, 0, 14)) * 30 * u}px)`, boxShadow: '0 20px 80px rgba(0,0,0,.4)' }}>
        <Magnifier size={46 * u} />
        <span style={{ fontFamily: FONTS.sans, fontSize: 38 * u, color: COLORS.creme }}>{shown}<span style={{ color: COLORS.or }}>{caret}</span></span>
      </div>

      {[0, 1, 2].map((i) => <Skeleton key={i} i={i} y={rowY(i + mv)} o={0.55 - 0.2 * mv} />)}

      <div style={{ position: 'absolute', left: ui.left, top: rowY(3 - 3 * mv), width: ui.w, height: rowH, borderRadius: 26 * u, display: 'flex', alignItems: 'center', gap: 26 * u, padding: `0 ${26 * u}px`,
        opacity: interpolate(frame, [s(0.7), s(1.0)], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) * (0.38 + 0.62 * glow),
        background: glow > 0 ? `linear-gradient(135deg, rgba(217,183,102,${0.22 * glow}), rgba(56,39,31,.5))` : 'rgba(245,240,230,.07)',
        border: `${1.5 * u}px solid rgba(196,154,69,${0.25 + 0.75 * glow})`, boxShadow: `0 0 ${90 * glow * u}px rgba(196,154,69,${0.55 * glow})`, transform: `scale(${1 + 0.035 * glow})` }}>
        <div style={{ width: 80 * u, height: 80 * u, borderRadius: 18 * u, background: 'linear-gradient(135deg,#D9B766,#B19760)' }} />
        <div style={{ fontFamily: FONTS.serif, fontSize: 44 * u, fontWeight: 600, color: COLORS.creme }}>Votre établissement</div>
      </div>

      <SyncTitle id="s_etsi" text="Et si votre établissement pouvait être plus facilement découvert ?" sceneStart={start} until={end - 0.1} size={isV ? 76 : 72} italic weight={400} style={box} align={isV ? 'center' : 'left'} />
    </AbsoluteFill>
  );
};
