import React from 'react';
import { AbsoluteFill, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { NOISE } from '../config/assets';
import { rnd } from '../animations/motion';

/** Couche « cinéma » appliquée au-dessus de toute la vidéo : vignettage, lueur chaude, grain fin. */
export const Cinema: React.FC<{ grain?: number }> = ({ grain = 0.11 }) => {
  const frame = useCurrentFrame();
  const ox = Math.floor(rnd(frame * 1.7) * 512);
  const oy = Math.floor(rnd(frame * 3.1 + 5) * 512);
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0) 55%, rgba(8,6,4,.55) 100%)' }} />
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(196,154,69,.08), rgba(56,39,31,.10))', mixBlendMode: 'soft-light' }} />
      <AbsoluteFill
        style={{
          backgroundImage: `url(${staticFile(NOISE)})`, backgroundSize: '512px 512px',
          backgroundPosition: `${ox}px ${oy}px`, opacity: grain, mixBlendMode: 'overlay',
        }}
      />
    </AbsoluteFill>
  );
};

/** Dégradé sombre pour garantir la lisibilité du texte sur smartphone. */
export const Scrim: React.FC<{ from?: 'bottom' | 'top' | 'left' | 'full'; strength?: number }> = ({ from = 'bottom', strength = 0.7 }) => {
  const g: Record<string, string> = {
    bottom: `linear-gradient(0deg, rgba(10,8,6,${strength}) 0%, rgba(10,8,6,${strength * 0.55}) 32%, rgba(10,8,6,0) 62%)`,
    top: `linear-gradient(180deg, rgba(10,8,6,${strength}) 0%, rgba(10,8,6,0) 55%)`,
    left: `linear-gradient(90deg, rgba(10,8,6,${strength}) 0%, rgba(10,8,6,${strength * 0.5}) 40%, rgba(10,8,6,0) 75%)`,
    full: `rgba(10,8,6,${strength})`,
  };
  return <AbsoluteFill style={{ background: g[from] }} />;
};

export const useU = () => {
  const { width, height } = useVideoConfig();
  return { u: Math.min(width, height) / 1080, isV: height > width, width, height };
};
