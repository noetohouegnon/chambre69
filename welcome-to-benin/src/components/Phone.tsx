import React from 'react';
import { Img, staticFile, useCurrentFrame } from 'remotion';
import { easeOut, easeInOut, prog } from '../animations/motion';
import { COLORS, FONTS } from '../config/brand';
import { useU } from './Cinema';

export type ScreenItem = { src: string; at: number; /** décalage vertical de l'image (%) pour cadrer */ y?: number };

type Props = {
  /** largeur de l'écran (px à échelle 1080) */
  width: number;
  /** image d'entrée du téléphone */
  at: number;
  until: number;
  screens: ScreenItem[];
  /** captures à ratio mobile (390×844) */
  ratio?: number;
  style?: React.CSSProperties;
  tilt?: number;
  /** captures bureau en cadre « ordinateur » */
  desktop?: boolean;
};

const BEZEL = 14;

/**
 * Smartphone générique (sans marque) affichant de VRAIES captures d'écran du site.
 * Les captures défilent avec un glissement vertical + léger zoom pour donner de la vie.
 */
export const Phone: React.FC<Props> = ({ width, at, until, screens, ratio = 390 / 844, style, tilt = -5 }) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const w = width * u;
  const h = w / ratio;
  const enter = prog(frame, at, 26);
  const leave = prog(frame, until - 14, 14, easeInOut);
  const opacity = enter * (1 - leave);
  if (frame < at - 1 || frame > until + 1) return null;
  const float = Math.sin((frame - at) / 38) * 7 * u;
  return (
    <div
      style={{
        position: 'absolute', width: w + BEZEL * 2 * u, height: h + BEZEL * 2 * u, opacity,
        transform: `perspective(2200px) rotateY(${tilt * (1 - enter * 0.55)}deg) translateY(${(1 - enter) * 120 * u + float - leave * 60 * u}px) scale(${0.92 + 0.08 * enter})`,
        borderRadius: 74 * u, padding: BEZEL * u, boxSizing: 'border-box',
        background: 'linear-gradient(145deg,#2a2622,#0e0c0a)',
        boxShadow: `0 0 0 2px rgba(196,154,69,.45), 0 60px 140px rgba(0,0,0,.65), 0 0 120px rgba(196,154,69,.18)`, ...style,
      }}
    >
      <div style={{ position: 'relative', width: w, height: h, borderRadius: 60 * u, overflow: 'hidden', background: COLORS.nuit }}>
        {screens.map((sc, i) => {
          const lf = frame - sc.at;
          if (lf < 0) return null;
          const slide = prog(lf, 0, 20, easeOut);
          const drift = Math.min(1, lf / 140);
          return (
            <Img
              key={i}
              src={staticFile(sc.src)}
              style={{
                position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: `50% ${sc.y ?? 0}%`,
                opacity: i === 0 ? 1 : slide, transform: `translateY(${(1 - slide) * 9}%) scale(${1 + drift * 0.035})`,
                transformOrigin: '50% 30%',
              }}
            />
          );
        })}
        {/* île dynamique générique */}
        <div style={{ position: 'absolute', top: 16 * u, left: '50%', width: 118 * u, height: 32 * u, marginLeft: -59 * u, borderRadius: 20 * u, background: '#050403' }} />
        {/* reflet de verre */}
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(115deg, rgba(255,255,255,.10), rgba(255,255,255,0) 30%)', pointerEvents: 'none' }} />
      </div>
    </div>
  );
};

/** Bulle d'info en verre dépoli, ancrée au téléphone. */
export const Callout: React.FC<{ text: string; sub?: string; at: number; until: number; style?: React.CSSProperties; icon?: string }> = ({
  text, sub, at, until, style, icon = '✓',
}) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const p = prog(frame, at, 18);
  const out = 1 - prog(frame, until - 9, 9);
  if (frame < at - 1 || frame > until + 1) return null;
  return (
    <div
      style={{
        position: 'absolute', display: 'flex', alignItems: 'center', gap: 20 * u, padding: `${22 * u}px ${34 * u}px`, borderRadius: 28 * u,
        background: 'rgba(23,20,17,.78)', border: '1.5px solid rgba(196,154,69,.7)', backdropFilter: 'blur(14px)',
        color: COLORS.creme, fontFamily: FONTS.sans, boxShadow: '0 20px 80px rgba(0,0,0,.55), 0 0 60px rgba(196,154,69,.22)',
        opacity: p * out, transform: `translateY(${(1 - p) * 40 * u}px) scale(${0.95 + 0.05 * p})`, ...style,
      }}
    >
      <div style={{ width: 54 * u, height: 54 * u, borderRadius: 27 * u, background: 'linear-gradient(135deg,#D9B766,#B19760)', color: COLORS.noir, fontWeight: 700, fontSize: 30 * u, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{icon}</div>
      <div>
        <div style={{ fontSize: 30 * u, fontWeight: 600, lineHeight: 1.2 }}>{text}</div>
        {sub && <div style={{ fontSize: 22 * u, fontWeight: 400, opacity: 0.8, marginTop: 4 * u }}>{sub}</div>}
      </div>
    </div>
  );
};
