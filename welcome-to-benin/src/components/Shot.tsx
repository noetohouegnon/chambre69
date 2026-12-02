import React from 'react';
import { AbsoluteFill, Img, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { fadeIO } from '../animations/motion';

type Props = {
  src: string;
  kind?: 'image' | 'video';
  /** orientation de la source : p = portrait, l = paysage */
  orient?: 'p' | 'l';
  /** durée de visibilité du plan (images) */
  dur: number;
  zoom?: [number, number];
  panX?: [number, number];
  panY?: [number, number];
  /** object-position (cadrage) */
  focus?: string;
  /** animation de cadrage horizontal (%) pour les images très larges en 9:16 */
  focusPan?: [number, number];
  /** début dans la vidéo source (secondes) */
  videoFrom?: number;
  fadeIn?: number;
  fadeOut?: number;
  /** Étalonnage commun à tous les plans (cohérence). */
  grade?: string;
  dim?: number;
  /** 'band' : en 9:16, une image large est montrée NETTE en bande centrale (fond flouté) au lieu d'être agrandie */
  mode?: 'cover' | 'band';
  /** largeur / hauteur de la source (pour la bande) */
  w?: number;
  h?: number;
};

export const GRADE = 'contrast(1.07) saturate(1.1) sepia(0.12) brightness(0.97)';

/**
 * Plan photo/vidéo avec mouvement de caméra simulé (push-in + pan) et étalonnage unique.
 * Recomposition : en 16:9, une source portrait est cadrée (fond flouté + image nette), pas étirée ni rognée.
 */
export const Shot: React.FC<Props> = ({
  src, kind = 'image', orient = 'l', dur, zoom = [1.06, 1.16], panX = [0, 0], panY = [0, 0],
  focus = '50% 50%', focusPan, videoFrom = 0, fadeIn = 10, fadeOut = 10, grade = GRADE, dim = 0, mode = 'cover', w: sw, h: sh,
}) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const isV = height > width;
  const k = Math.min(1, frame / Math.max(1, dur));
  const z = zoom[0] + (zoom[1] - zoom[0]) * k;
  const px = panX[0] + (panX[1] - panX[0]) * k;
  const py = panY[0] + (panY[1] - panY[0]) * k;
  const pos = focusPan ? `${focusPan[0] + (focusPan[1] - focusPan[0]) * k}% 50%` : focus;
  const tf = `translate(${px}%, ${py}%) scale(${z})`;
  const opacity = fadeIO(frame, dur, fadeIn, fadeOut);
  const url = staticFile(src);

  const media = (style: React.CSSProperties) =>
    kind === 'video' ? (
      <OffthreadVideo src={url} muted startFrom={Math.round(videoFrom * fps)} style={style} />
    ) : (
      <Img src={url} style={style} />
    );

  const framed = !isV && orient === 'p';
  const band = isV && mode === 'band' && !!sw && !!sh;

  return (
    <AbsoluteFill style={{ opacity, overflow: 'hidden', background: '#000' }}>
      {band ? (
        <>
          <AbsoluteFill style={{ filter: `blur(40px) brightness(0.5) saturate(1.2) ${grade}`, transform: 'scale(1.4)' }}>
            {media({ width: '100%', height: '100%', objectFit: 'cover' })}
          </AbsoluteFill>
          <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ width: '100%', aspectRatio: `${sw}/${sh}`, position: 'relative', overflow: 'hidden', boxShadow: '0 0 140px rgba(0,0,0,.7)', borderTop: '1px solid rgba(196,154,69,.35)', borderBottom: '1px solid rgba(196,154,69,.35)' }}>
              {media({ width: '100%', height: '100%', objectFit: 'cover', objectPosition: pos, transform: tf, filter: grade })}
            </div>
          </AbsoluteFill>
        </>
      ) : framed ? (
        <>
          <AbsoluteFill style={{ filter: `blur(40px) brightness(0.62) saturate(1.2) ${grade}`, transform: 'scale(1.3)' }}>
            {media({ width: '100%', height: '100%', objectFit: 'cover' })}
          </AbsoluteFill>
          <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ height: '100%', aspectRatio: '1.05', position: 'relative', overflow: 'hidden',
              boxShadow: '0 0 120px rgba(0,0,0,.6)', borderLeft: '1px solid rgba(196,154,69,.35)', borderRight: '1px solid rgba(196,154,69,.35)' }}>
              {media({ width: '100%', height: '100%', objectFit: 'cover', objectPosition: pos, transform: tf, filter: grade })}
            </div>
          </AbsoluteFill>
        </>
      ) : (
        media({ width: '100%', height: '100%', objectFit: 'cover', objectPosition: pos, transform: tf, filter: grade })
      )}
      {dim > 0 && <AbsoluteFill style={{ background: `rgba(10,8,6,${dim})` }} />}
    </AbsoluteFill>
  );
};
