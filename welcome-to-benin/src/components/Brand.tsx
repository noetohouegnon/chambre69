import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import { LOGO } from '../config/assets';
import { COLORS } from '../config/brand';
import { easeInOut, easeOut, prog, rnd } from '../animations/motion';
import { useU } from './Cinema';

/** Poussière dorée en suspension (profondeur + prestige). Déterministe. */
export const GoldDust: React.FC<{ count?: number; opacity?: number }> = ({ count = 38, opacity = 1 }) => {
  const frame = useCurrentFrame();
  const { width, height, u } = useU();
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', opacity }}>
      {Array.from({ length: count }).map((_, i) => {
        const x0 = rnd(i + 1) * width;
        const sp = 0.25 + rnd(i + 50) * 0.9;
        const y = (((rnd(i + 99) * height - frame * sp * 1.6 * u) % height) + height) % height;
        const x = x0 + Math.sin(frame / 40 + i) * 22 * u;
        const r = (2 + rnd(i + 7) * 5) * u;
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(frame / (18 + rnd(i) * 30) + i));
        return (
          <div key={i} style={{ position: 'absolute', left: x, top: y, width: r * 2, height: r * 2, borderRadius: '50%',
            background: 'radial-gradient(circle,#FFE9B0 0%,rgba(196,154,69,.7) 45%,rgba(196,154,69,0) 70%)', opacity: tw * 0.8,
            filter: r > 5 * u ? `blur(${r / 5}px)` : undefined }} />
        );
      })}
    </AbsoluteFill>
  );
};

/**
 * Logo officiel (version dorée du site) : dévoilement par balayage + éclat lumineux + halo.
 * `width` en px à échelle 1080.
 */
export const LogoReveal: React.FC<{ at: number; width: number; style?: React.CSSProperties; hold?: boolean }> = ({ at, width, style }) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const p = prog(frame, at, 34, easeInOut);
  const settle = prog(frame, at, 70, easeOut);
  const sweep = prog(frame, at + 22, 40, easeInOut);
  const w = width * u;
  const h = w * (845 / 2571);
  const url = staticFile(LOGO);
  if (frame < at - 1) return null;
  return (
    <div style={{ position: 'absolute', width: w, height: h, transform: `scale(${0.94 + 0.06 * settle})`, ...style }}>
      <div style={{ position: 'absolute', inset: -h * 0.6, background: `radial-gradient(ellipse at 50% 50%, rgba(196,154,69,${0.38 * settle}) 0%, rgba(196,154,69,0) 62%)`, filter: 'blur(14px)' }} />
      <Img src={url} style={{ width: '100%', height: '100%', clipPath: `inset(0 ${(1 - p) * 100}% 0 0)`, filter: 'drop-shadow(0 0 18px rgba(196,154,69,.45))', opacity: 0.55 + 0.45 * p }} />
      {/* éclat doré qui traverse les lettres */}
      <div
        style={{
          position: 'absolute', inset: 0, WebkitMaskImage: `url(${url})`, maskImage: `url(${url})`, WebkitMaskSize: '100% 100%', maskSize: '100% 100%',
          background: 'linear-gradient(105deg, rgba(255,250,235,0) 35%, rgba(255,246,214,.95) 50%, rgba(255,250,235,0) 65%)',
          backgroundSize: '250% 100%', backgroundPosition: `${120 - sweep * 140}% 0`, opacity: sweep > 0 && sweep < 1 ? 1 : 0,
        }}
      />
    </div>
  );
};

/** Filet or animé (séparateur). */
export const GoldRule: React.FC<{ at: number; width: number; style?: React.CSSProperties }> = ({ at, width, style }) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const p = prog(frame, at, 30);
  return <div style={{ position: 'absolute', height: 2 * u, width: width * u * p, background: `linear-gradient(90deg, rgba(196,154,69,0), ${COLORS.or}, rgba(196,154,69,0))`, ...style }} />;
};
