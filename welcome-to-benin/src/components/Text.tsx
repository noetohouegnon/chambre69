import React from 'react';
import { useCurrentFrame } from 'remotion';
import { COLORS, FONTS } from '../config/brand';
import { easeOut, prog } from '../animations/motion';
import { useU } from './Cinema';
import { s, spoken } from '../config/timeline';

type TitleProps = {
  text: string;
  /** image d'apparition / de disparition (locales à la scène) */
  at: number;
  until: number;
  size?: number;            // px à 1080 d'échelle
  weight?: 400 | 600 | 700;
  italic?: boolean;
  caps?: boolean;
  spacing?: number;         // letter-spacing en em
  color?: string;
  align?: 'left' | 'center';
  style?: React.CSSProperties;
  stagger?: number;
  font?: 'serif' | 'sans';
};

/** Titre cinématographique : apparition mot à mot (flou → net, léger glissement), puis fondu. */
export const Title: React.FC<TitleProps> = ({
  text, at, until, size = 84, weight = 600, italic = false, caps = false, spacing = 0, color = COLORS.creme,
  align = 'center', style, stagger = 3, font = 'serif',
}) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const words = text.split(' ');
  const out = 1 - prog(frame, until - 9, 9);
  if (frame < at - 1 || frame > until + 1) return null;
  return (
    <div
      style={{
        position: 'absolute', left: 0, right: 0, textAlign: align, color, opacity: out,
        fontFamily: font === 'serif' ? FONTS.serif : FONTS.sans, fontWeight: weight, fontStyle: italic ? 'italic' : 'normal',
        fontSize: size * u, lineHeight: 1.12, letterSpacing: `${spacing}em`, textTransform: caps ? 'uppercase' : 'none',
        textShadow: '0 2px 36px rgba(0,0,0,.6), 0 0 2px rgba(0,0,0,.35)', ...style,
      }}
    >
      {words.map((w, i) => {
        const p = prog(frame, at + i * stagger, 16);
        return (
          <span
            key={i}
            style={{
              display: 'inline-block', marginRight: '0.26em', opacity: p,
              transform: `translateY(${(1 - p) * 22 * u}px)`, filter: `blur(${(1 - p) * 8}px)`,
            }}
          >
            {w}
          </span>
        );
      })}
    </div>
  );
};

/** Petit libellé de lieu / métier avec filet or. */
export const Tag: React.FC<{ text: string; at: number; until: number; style?: React.CSSProperties; align?: 'left' | 'right' }> = ({
  text, at, until, style, align = 'left',
}) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const p = prog(frame, at, 18);
  const out = 1 - prog(frame, until - 8, 8);
  if (frame < at - 1 || frame > until + 1) return null;
  return (
    <div
      style={{
        position: 'absolute', display: 'flex', alignItems: 'center', gap: 16 * u, opacity: p * out,
        flexDirection: align === 'left' ? 'row' : 'row-reverse', color: COLORS.creme, fontFamily: FONTS.sans, fontWeight: 600,
        fontSize: 26 * u, letterSpacing: '0.28em', textShadow: '0 2px 18px rgba(0,0,0,.7)', ...style,
      }}
    >
      <span style={{ width: 90 * u * p, height: 2 * u, background: COLORS.or, display: 'inline-block' }} />
      {text}
    </div>
  );
};

/** Pastille (chip) dorée pour catégories / publics. */
export const Chip: React.FC<{ text: string; at: number; until?: number; style?: React.CSSProperties; gold?: boolean; size?: number }> = ({
  text, at, until = 99999, style, gold = false, size = 30,
}) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const p = prog(frame, at, 16, easeOut);
  const out = until > 99000 ? 1 : 1 - prog(frame, until - 8, 8);
  return (
    <div
      style={{
        opacity: p * out, transform: `translateY(${(1 - p) * 26 * u}px) scale(${0.94 + 0.06 * p})`,
        padding: `${16 * u}px ${30 * u}px`, borderRadius: 999,
        background: gold ? 'linear-gradient(135deg,#D9B766,#B19760)' : 'rgba(245,240,230,.10)',
        border: gold ? 'none' : '1px solid rgba(196,154,69,.55)', color: gold ? COLORS.noir : COLORS.creme,
        fontFamily: FONTS.sans, fontWeight: 600, fontSize: size * u, letterSpacing: '0.04em',
        backdropFilter: 'blur(10px)', boxShadow: '0 8px 40px rgba(0,0,0,.35)', whiteSpace: 'nowrap', ...style,
      }}
    >
      {text}
    </div>
  );
};

type SyncProps = {
  /** phrase dite (cues.json) */
  id: string;
  /** texte affiché (par défaut : le texte dit) */
  text: string;
  /** mots affichés → plage des mots PRONONCÉS [début, fin[ (par défaut : toute la phrase) */
  range?: [number, number];
  /** début de la scène (s du film) : les images sont locales à la scène */
  sceneStart: number;
  /** instant de disparition (s du film) */
  until: number;
  size?: number;
  weight?: 400 | 600 | 700;
  italic?: boolean;
  caps?: boolean;
  spacing?: number;
  color?: string;
  align?: 'left' | 'center';
  style?: React.CSSProperties;
  font?: 'serif' | 'sans';
  /** apparition anticipée (images) pour que le mot soit déjà lisible quand il est prononcé */
  lead?: number;
};

/**
 * Titre calé sur la voix : chaque mot apparaît à l'instant où il est prononcé.
 * Garantit que ce qui est dit correspond à ce qui est affiché.
 */
export const SyncTitle: React.FC<SyncProps> = ({
  id, text, range, sceneStart, until, size = 84, weight = 600, italic = false, caps = false, spacing = 0, color = COLORS.creme,
  align = 'center', style, font = 'serif', lead = 4,
}) => {
  const frame = useCurrentFrame();
  const { u } = useU();
  const sp = spoken(id);
  const toks = text.split(' ');
  const [a, b] = range ?? [0, sp.length];
  const slice = sp.slice(a, b);
  const times = toks.map((_, i) => {
    if (slice.length === toks.length) return slice[i].s;
    const f = toks.length === 1 ? 0 : i / (toks.length - 1);
    const first = slice[0]?.s ?? 0; const last = slice[slice.length - 1]?.s ?? first;
    return first + (last - first) * f;
  });
  const base = s(sceneStart);
  const first = s(times[0]) - base - lead;
  const out = 1 - prog(frame, s(until) - base - 9, 9);
  if (frame < first - 1 || frame > s(until) - base + 1) return null;
  return (
    <div
      style={{
        position: 'absolute', left: 0, right: 0, textAlign: align, color, opacity: out,
        fontFamily: font === 'serif' ? FONTS.serif : FONTS.sans, fontWeight: weight, fontStyle: italic ? 'italic' : 'normal',
        fontSize: size * u, lineHeight: 1.14, letterSpacing: `${spacing}em`, textTransform: caps ? 'uppercase' : 'none',
        textShadow: '0 2px 36px rgba(0,0,0,.65), 0 0 2px rgba(0,0,0,.4)', ...style,
      }}
    >
      {toks.map((w, i) => {
        const p = prog(frame, s(times[i]) - base - lead, 12);
        return (
          <span key={i} style={{ display: 'inline-block', marginRight: '0.26em', opacity: p, transform: `translateY(${(1 - p) * 18 * u}px)`, filter: `blur(${(1 - p) * 6}px)` }}>
            {w}
          </span>
        );
      })}
    </div>
  );
};
