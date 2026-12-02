import React from 'react';
import { Img, staticFile, useCurrentFrame } from 'remotion';
import { COLORS, FONTS } from '../config/brand';
import { easeInOut, prog } from '../animations/motion';
import { s } from '../config/timeline';

/**
 * Pages RÉELLES de welcometobenin.com capturées en entier (390 px de large, ×2), sans bandeau cookies
 * ni bouton flottant. `h` = hauteur de la page en pixels CSS.
 */
export const PAGES = {
  home: { src: 'assets/screenshots/page-home.jpg', h: 9168 },
  transport: { src: 'assets/screenshots/page-transport.jpg', h: 3134 },
  tarifs: { src: 'assets/screenshots/page-tarifs.jpg', h: 5601 },
} as const;
export type PageName = keyof typeof PAGES;

/** Positions de défilement vérifiées (pixels CSS de la page) : le bloc visé est entier, jamais coupé. */
export const SCROLL = {
  home: { top: 0, portes: 853 },
  tarifs: { top: 0, gratuit: 1160, inclus: 1830 },
  transport: { top: 0, fiche: 700 },
} as const;

export type ScrollKey = { t: number; y: number };

/** Dimensions extérieures d'un téléphone dont l'ÉCRAN mesure `w` px de large (écran logique 390×844). */
export const phoneBox = (w: number) => {
  const k = w / 390;
  const bezel = 11 * k;
  return { k, bezel, outerW: w + 2 * bezel, outerH: 844 * k + 2 * bezel };
};

const scrollAt = (keys: ScrollKey[], now: number) => {
  let y = keys[0].y;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (now <= a.t) { y = a.y; break; }
    if (now >= b.t) { y = b.y; continue; }
    y = a.y + (b.y - a.y) * easeInOut((now - a.t) / (b.t - a.t));
    break;
  }
  return y;
};

const StatusBar: React.FC<{ w: number; k: number }> = ({ w, k }) => (
  <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: 50 * k, background: '#09111a' }}>
    <div style={{ position: 'absolute', left: 36 * k, top: 14 * k, fontFamily: FONTS.sans, fontWeight: 600, fontSize: 15.5 * k, color: COLORS.creme, lineHeight: `${22 * k}px` }}>9:41</div>
    <div style={{ position: 'absolute', left: (w - 122 * k) / 2, top: 11 * k, width: 122 * k, height: 35 * k, borderRadius: 18 * k, background: '#000' }} />
    <svg style={{ position: 'absolute', right: 30 * k, top: 16 * k }} width={64 * k} height={18 * k} viewBox="0 0 64 18" fill="none">
      <g fill={COLORS.creme}>
        <rect x="0" y="11" width="3" height="5" rx="1" /><rect x="5" y="8" width="3" height="8" rx="1" />
        <rect x="10" y="5" width="3" height="11" rx="1" /><rect x="15" y="2" width="3" height="14" rx="1" />
        <circle cx="31.5" cy="14.2" r="1.5" />
        <rect x="45" y="4.5" width="13" height="8" rx="1.8" />
      </g>
      <g stroke={COLORS.creme} strokeWidth="1.8" strokeLinecap="round">
        <path d="M25 8.6a9 9 0 0 1 13 0" /><path d="M27.6 11.4a5.2 5.2 0 0 1 7.8 0" />
      </g>
      <rect x="43.5" y="3" width="17" height="11" rx="3" stroke={COLORS.creme} strokeOpacity="0.5" strokeWidth="1.2" />
      <path d="M62.2 7v4" stroke={COLORS.creme} strokeOpacity="0.5" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  </div>
);

type Props = {
  page: PageName;
  /** points de défilement : t = seconde du film, y = pixels CSS de la page */
  keys: ScrollKey[];
  /** apparition / disparition (secondes du film) */
  at: number;
  until: number;
  /** largeur de l'ÉCRAN en px */
  width: number;
  left: number;
  top: number;
  /** début de la séquence qui contient ce téléphone (secondes du film) ; 0 pour un montage à plat */
  sceneStart?: number;
};

/**
 * Smartphone générique (sans marque). Barre d'état + îlot dans une zone sûre ; en-tête réel du site fixe sous la
 * barre ; la page défile comme sur un vrai téléphone. Aucun zoom, aucune inclinaison, aucun rognage du contenu.
 */
export const ScrollPhone: React.FC<Props> = ({ page, keys, at, until, width, left, top, sceneStart = 0 }) => {
  const frame = useCurrentFrame();
  const { k, bezel, outerW, outerH } = phoneBox(width);
  const base = s(sceneStart);
  const now = (frame + base) / 30;
  const fa = s(at) - base, fb = s(until) - base;
  if (frame < fa - 1 || frame > fb + 1) return null;
  const enter = prog(frame, fa, 20);
  const leave = prog(frame, fb - 10, 10);
  const o = enter * (1 - leave);
  const scroll = scrollAt(keys, now);
  const headerOn = Math.max(0, Math.min(1, (scroll - 4) / 36));
  const float = Math.sin((frame - fa) / 40) * 4 * k;
  const pg = PAGES[page];
  return (
    <div
      style={{
        position: 'absolute', left, top, width: outerW, height: outerH, boxSizing: 'border-box', padding: bezel, opacity: o,
        transform: `translateY(${(1 - enter) * 40 + float}px) scale(${0.96 + 0.04 * enter})`,
        borderRadius: 57 * k, background: 'linear-gradient(145deg,#2b2723,#0c0a09)',
        boxShadow: `0 0 0 ${1.6 * k}px rgba(196,154,69,.5), 0 ${46 * k}px ${110 * k}px rgba(0,0,0,.6), 0 0 ${80 * k}px rgba(196,154,69,.15)`,
      }}
    >
      <div style={{ position: 'relative', width, height: 844 * k, borderRadius: 46 * k, overflow: 'hidden', background: '#09111a' }}>
        {/* page défilante */}
        <div style={{ position: 'absolute', left: 0, top: 50 * k, width, height: 794 * k, overflow: 'hidden' }}>
          <Img src={staticFile(pg.src)} style={{ position: 'absolute', left: 0, top: 0, width, height: pg.h * k, transform: `translateY(${-scroll * k}px)` }} />
        </div>
        {/* en-tête fixe du site (identique sur toutes les pages), visible dès que la page défile */}
        <div style={{ position: 'absolute', left: 0, top: 50 * k, width, height: 72 * k, overflow: 'hidden', opacity: headerOn, background: '#09111a', borderBottom: `${k}px solid rgba(196,154,69,.28)` }}>
          <Img src={staticFile(PAGES.tarifs.src)} style={{ position: 'absolute', left: 0, top: 0, width, height: PAGES.tarifs.h * k }} />
        </div>
        <StatusBar w={width} k={k} />
        {/* fondu bas + indicateur d'accueil */}
        <div style={{ position: 'absolute', left: 0, bottom: 0, width, height: 46 * k, background: 'linear-gradient(0deg, rgba(9,17,26,.95), rgba(9,17,26,0))' }} />
        <div style={{ position: 'absolute', bottom: 9 * k, left: (width - 134 * k) / 2, width: 134 * k, height: 5 * k, borderRadius: 3 * k, background: 'rgba(245,240,230,.82)' }} />
      </div>
    </div>
  );
};
