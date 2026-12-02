import React from 'react';
import { AbsoluteFill, Img, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { FontGate } from '../styles/fonts';
import { AudioTrack } from '../audio/AudioTrack';
import { Cinema } from '../components/Cinema';
import { Shot } from '../components/Shot';
import { Chip, SyncTitle } from '../components/Text';
import { ScrollPhone, SCROLL, phoneBox } from '../components/ScrollPhone';
import { GoldDust, LogoReveal } from '../components/Brand';
import { Socials, UrlPill } from '../scenes/Scene5';
import { CLIP, LOGO, PHOTO, SCREEN } from '../config/assets';
import { COLORS, FONTS } from '../config/brand';
import { TOTAL_SECONDS, cue, s, spoken, word } from '../config/timeline';
import { easeOut, prog } from '../animations/motion';

/**
 * STYLE B — « COURT MÉTRAGE PUBLICITAIRE »
 * Même voix, même musique, même texte que le film principal ; autre réalisation :
 * format cinéma (bandes noires + sous-titres dans les bandes), étalonnage chaud/froid,
 * éclats de lumière aux coupes, mots-clés plein cadre, plans de vraies vidéos Freepik.
 */
const G = 'contrast(1.12) saturate(0.95) sepia(0.16) hue-rotate(-3deg) brightness(0.98)';

/** Éclat de lumière dorée à une coupe (instant en secondes du film). */
const Leak: React.FC<{ t: number; side?: 'l' | 'r'; dur?: number }> = ({ t, side = 'l', dur = 20 }) => {
  const f = useCurrentFrame() - s(t) + 4;
  if (f < 0 || f > dur) return null;
  const k = f / dur;
  const o = Math.sin(Math.PI * k);
  const x = side === 'l' ? -15 + 75 * k : 115 - 75 * k;
  return (
    <AbsoluteFill style={{ mixBlendMode: 'screen', opacity: 0.8 * o, background: `radial-gradient(55% 95% at ${x}% 45%, rgba(255,196,96,.95), rgba(255,112,24,.42) 40%, rgba(0,0,0,0) 72%)` }} />
  );
};

/** Mot-clé plein cadre, prononcé à cet instant. */
const WordCard: React.FC<{ text: string; a: number; b: number; size: number }> = ({ text, a, b, size }) => {
  const f = useCurrentFrame();
  const fa = s(a) - 3, fb = s(b);
  if (f < fa || f > fb + 2) return null;
  const p = prog(f, fa, 12, easeOut);
  const out = 1 - prog(f, fb - 6, 6);
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', opacity: p * out, flexDirection: 'column' }}>
      <div style={{ fontFamily: FONTS.serif, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', fontSize: size, color: COLORS.creme, textAlign: 'center', padding: '0 50px',
        textShadow: '0 6px 70px rgba(0,0,0,.8), 0 0 2px rgba(0,0,0,.5)', transform: `scale(${1.12 - 0.12 * p})`, filter: `blur(${(1 - p) * 10}px)` }}>{text}</div>
      <div style={{ marginTop: 26, width: 240 * p, height: 3, background: COLORS.or }} />
    </AbsoluteFill>
  );
};

const cut = (key: string, a: number, b: number, render: (d: number) => React.ReactNode) => (
  <Sequence key={key} from={s(a)} durationInFrames={s(b) - s(a)}>{render(s(b) - s(a))}</Sequence>
);

export const Film: React.FC = () => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const isV = height > width;
  const pic = isV ? { y: 230, h: 1460, w: 1080 } : { y: 132, h: 816, w: 1920 };
  const capTop = isV ? pic.y + pic.h + 34 : pic.y + pic.h + 22;
  const capStyle: React.CSSProperties = { top: capTop, left: isV ? 70 : 120, right: isV ? 70 : 120 };
  const capSize = isV ? 50 : 44;
  const clip = (c: { v: string; h: string }) => (isV ? c.v : c.h);
  const phoneW = isV ? 500 : 330;                // largeur de l'ÉCRAN
  const pb = phoneBox(phoneW);
  const phoneX = (pic.w - pb.outerW) / 2;
  const phoneY = isV ? 60 : (pic.h - pb.outerH) / 2;
  // pastilles : sous le téléphone en vertical, à gauche en horizontal (jamais en recouvrement)
  const chipBox: React.CSSProperties = isV
    ? { position: 'absolute', left: 0, right: 0, top: phoneY + pb.outerH + 40, display: 'flex', gap: 16, justifyContent: 'center' }
    : { position: 'absolute', right: pic.w - phoneX + 60, top: pic.h / 2 - 60, display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'flex-end' };
  const wordSize = isV ? 112 : 118;

  const cD = cue('s_decouvrez'), cM = cue('s_magazine'), cCat = cue('s_categories'), cP = cue('s_place'), cR = cue('s_rejoignez'), cPub = cue('s_publics');
  const cMer = cue('s_merite'), cU = cue('s_url'), cW = cue('s_welcome'), cS = cue('s_slogan');
  const cH = cue('s_hotel'), cRes = cue('s_resto'), cG = cue('s_guide'), cC = cue('s_chauffeur'), cE = cue('s_etsi'), cB = cue('s_benin');
  const urlWord = word('welcometobenincom');
  const fadeAll = 1 - prog(frame, s(TOTAL_SECONDS - 0.7), s(0.7));
  const logoTop = isV ? 78 : 30;

  const Cap = ({ id, text, range, until }: { id: string; text: string; range?: [number, number]; until: number }) => (
    <SyncTitle id={id} text={text} range={range} sceneStart={0} until={until} size={capSize} italic weight={400} style={capStyle} />
  );
  const blurBg = (key: string, a: number, b: number, c: { v: string; h: string }) =>
    cut(key, a, b, (d) => (
      <AbsoluteFill style={{ filter: 'blur(16px) brightness(0.42)', transform: 'scale(1.12)' }}>
        <Shot src={clip(c)} kind="video" dur={d} zoom={[1.0, 1.05]} grade={G} fadeIn={8} fadeOut={8} />
      </AbsoluteFill>
    ));

  const sp = spoken('s_publics');
  const tPub = [sp[0].s, sp[1].s, sp[2].s, sp[3].s];

  return (
    <FontGate>
      <AbsoluteFill style={{ background: '#000', opacity: fadeAll }}>
        {/* ─────────── IMAGE : fenêtre cinéma ─────────── */}
        <div style={{ position: 'absolute', left: 0, top: pic.y, width: pic.w, height: pic.h, overflow: 'hidden', background: '#000' }}>
          {/* 1 · Ouverture : le Bénin (photos du site) */}
          {cut('o1', 0, 3.1, (d) => <Shot {...(isV ? PHOTO.ganvieStilt : PHOTO.bouche)} dur={d} zoom={[1.04, 1.18]} panY={[2, -2]} focus="50% 58%" grade={G} fadeIn={16} fadeOut={8} />)}
          {cut('o2', 2.9, 5.0, (d) => <Shot {...(isV ? PHOTO.gaaniDancers : PHOTO.vodunDancers)} dur={d} zoom={[1.05, 1.16]} focus="50% 36%" grade={G} fadeIn={8} fadeOut={8} />)}
          {cut('o3', 4.8, cH.start + 0.15, (d) => <Shot {...(isV ? PHOTO.grandPopoSunset : PHOTO.somba)} dur={d} zoom={[1.03, 1.12]} focus="50% 55%" grade={G} fadeIn={8} fadeOut={8} />)}

          {/* 2 · Ceux qui accueillent */}
          {cut('hotel', cH.start - 0.12, cRes.start + 0.12, (d) => <Shot src={clip(CLIP.hotel)} kind="video" dur={d} zoom={[1.0, 1.08]} focus="50% 30%" grade={G} fadeIn={8} fadeOut={8} />)}
          {cut('chef', cRes.start - 0.1, cG.start + 0.12, (d) => <Shot src={clip(CLIP.chef)} kind="video" dur={d} zoom={[1.0, 1.08]} focus="50% 30%" grade={G} fadeIn={8} fadeOut={8} />)}
          {cut('guide1', cG.start - 0.1, cG.start + 1.5, (d) => <Shot src={clip(CLIP.coupleWalk)} kind="video" dur={d} zoom={[1.0, 1.08]} focus="50% 35%" grade={G} fadeIn={8} fadeOut={8} />)}
          {cut('guide2', cG.start + 1.35, cC.start + 0.12, (d) => <Shot {...(isV ? PHOTO.pythonTemple : PHOTO.palace)} dur={d} zoom={[1.04, 1.16]} focus="50% 55%" grade={G} fadeIn={8} fadeOut={8} />)}
          {cut('chauf', cC.start - 0.1, cE.start + 0.12, (d) => <Shot src={clip(CLIP.chauffeur)} kind="video" dur={d} zoom={[1.0, 1.08]} focus="50% 40%" grade={G} fadeIn={8} fadeOut={8} />)}

          {/* 3 · « Et si votre établissement… » : les voyageurs cherchent, les professionnels attendent */}
          {cut('plan', cE.start - 0.1, cE.start + 1.9, (d) => <Shot src={clip(CLIP.couplePlan)} kind="video" dur={d} zoom={[1.0, 1.08]} focus="50% 35%" grade={G} fadeIn={8} fadeOut={8} />)}
          {cut('mgr', cE.start + 1.75, cE.start + 3.0, (d) => <Shot src={clip(CLIP.manager)} kind="video" dur={d} zoom={[1.0, 1.1]} focus="50% 28%" grade={G} fadeIn={8} fadeOut={8} />)}
          {cut('cafe', cE.start + 2.85, cD.start + 0.15, (d) => <Shot src={clip(CLIP.cafe)} kind="video" dur={d} zoom={[1.0, 1.1]} focus="50% 30%" grade={G} fadeIn={8} fadeOut={10} />)}

          {/* 4 · Révélation de Welcome to benin */}
          <Sequence from={s(cD.start - 0.1)} durationInFrames={s(cM.start + 0.1) - s(cD.start - 0.1)}>
            <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 45%, #33261a 0%, ${COLORS.noir} 62%, #0a0807 100%)` }} />
            <GoldDust count={26} opacity={0.7} />
            <LogoReveal at={s(0.1)} width={isV ? 800 : 620} style={{ left: (pic.w - (isV ? 800 : 620)) / 2, top: pic.h / 2 - (isV ? 800 : 620) * 0.329 / 2 - 10 }} />
          </Sequence>
          {blurBg('mbg', cM.start - 0.3, cCat.start + 0.1, CLIP.traveler)}
          <ScrollPhone page="home" width={phoneW} left={phoneX} top={phoneY} at={cM.start - 0.25} until={cCat.start + 0.05}
            keys={[{ t: cM.start - 0.25, y: SCROLL.home.top }, { t: word('lannuaire') - 0.3, y: SCROLL.home.top }, { t: word('lannuaire') + 0.9, y: SCROLL.home.portes }]} />

          {/* Catégories : un mot, un plan */}
          {[
            { w: 'hébergement', t: 'Hébergement', ph: PHOTO.pool, f: '50% 55%' },
            { w: 'transport', t: 'Transport', ph: isV ? PHOTO.cars : PHOTO.portAerial, f: '50% 40%' },
            { w: 'restauration', t: 'Restauration', ph: PHOTO.streetFood, f: '50% 45%', hClip: CLIP.chef },
            { w: 'loisirs', t: 'Loisirs', ph: isV ? PHOTO.ganvieMarket : PHOTO.loversCanal, f: '50% 50%' },
            { w: 'bien-être', t: 'Bien-être', ph: PHOTO.vodunActivities, f: '50% 50%' },
          ].map((it, i, arr) => {
            const a = word(it.w) - 0.05;
            const b = i + 1 < arr.length ? word(arr[i + 1].w) - 0.05 : cP.start - 0.05;
            return (
              <React.Fragment key={it.w}>
                {cut('cat' + i, a, b + 0.12, (d) => (
                  <>
                    {!isV && 'hClip' in it && it.hClip ? <Shot src={it.hClip.h} kind="video" dur={d} zoom={[1.0, 1.08]} focus="50% 30%" grade={G} dim={0.3} fadeIn={5} fadeOut={5} /> : <Shot {...it.ph} dur={d} zoom={[1.06, 1.2]} focus={it.f} grade={G} dim={0.38} fadeIn={5} fadeOut={5} />}
                  </>
                ))}
                <WordCard text={it.t} a={a} b={b} size={wordSize} />
              </React.Fragment>
            );
          })}
          {cut('place', cP.start - 0.1, cR.start + 0.1, (d) => <Shot src={clip(CLIP.portrait)} kind="video" dur={d} zoom={[1.0, 1.1]} focus="50% 30%" grade={G} dim={0.15} fadeIn={8} fadeOut={8} />)}
          <SyncTitle id="s_place" text="Votre activité a sa place." sceneStart={0} until={cR.start - 0.02} size={isV ? 96 : 88} italic weight={400}
            style={{ top: isV ? 1090 : 600, left: 40, right: 40 }} />

          {/* Gratuit, vérifié */}
          {blurBg('rbg', cR.start - 0.1, cPub.start + 0.1, CLIP.cafe)}
          <ScrollPhone page="tarifs" width={phoneW} left={phoneX} top={phoneY} at={cR.start - 0.1} until={cPub.start + 0.05}
            keys={[{ t: cR.start - 0.1, y: SCROLL.tarifs.top }, { t: word('faites-vous') - 0.5, y: SCROLL.tarifs.top }, { t: word('faites-vous') + 0.6, y: SCROLL.tarifs.gratuit },
              { t: word('après') - 0.3, y: SCROLL.tarifs.gratuit }, { t: word('après') + 0.9, y: SCROLL.tarifs.inclus }]} />
          <div style={chipBox}>
            <Chip text="OFFRE DE LANCEMENT" at={s(word('gratuitement'))} until={s(cPub.start - 0.02)} gold size={26} />
            <Chip text="✓ Vérifié" at={s(word('vérification'))} until={s(cPub.start - 0.02)} size={26} />
          </div>

          {/* Voyageurs, diaspora, investisseurs */}
          {cut('v1', cPub.start - 0.1, tPub[1] - 0.05 + 0.12, (d) => <Shot src={clip(CLIP.couple)} kind="video" dur={d} zoom={[1.0, 1.08]} focus="50% 30%" grade={G} dim={0.3} fadeIn={6} fadeOut={6} />)}
          {cut('v2', tPub[1] - 0.05, tPub[2] - 0.05 + 0.12, (d) => <Shot src={clip(CLIP.traveler)} kind="video" dur={d} zoom={[1.0, 1.08]} focus="50% 30%" grade={G} dim={0.3} fadeIn={6} fadeOut={6} />)}
          {cut('v3', tPub[2] - 0.05, tPub[3] - 0.05 + 0.12, (d) => <Shot src={clip(CLIP.portrait)} kind="video" dur={d} zoom={[1.0, 1.1]} focus="50% 30%" grade={G} dim={0.3} fadeIn={6} fadeOut={6} />)}
          <WordCard text="Voyageurs" a={tPub[0]} b={tPub[1] - 0.05} size={wordSize} />
          <WordCard text="Diaspora" a={tPub[1]} b={tPub[2] - 0.05} size={wordSize} />
          <WordCard text="Investisseurs" a={tPub[2]} b={tPub[3] - 0.05} size={isV ? 92 : 108} />
          {blurBg('pbg', tPub[3] - 0.15, cMer.start + 0.1, CLIP.coupleWalk)}
          <ScrollPhone page="transport" width={phoneW} left={phoneX} top={phoneY} at={tPub[3] - 0.1} until={cMer.start + 0.05}
            keys={[{ t: tPub[3] - 0.1, y: SCROLL.transport.top }, { t: tPub[3] + 0.6, y: SCROLL.transport.top }, { t: tPub[3] + 1.6, y: SCROLL.transport.fiche }]} />

          {/* 5 · « Votre établissement mérite d'être découvert. » */}
          {cut('m1', cMer.start - 0.1, cMer.start + 1.0, (d) => <Shot src={clip(CLIP.portrait)} kind="video" dur={d} zoom={[1.0, 1.1]} focus="50% 30%" grade={G} fadeIn={6} fadeOut={5} />)}
          {cut('m2', cMer.start + 0.9, cMer.start + 1.9, (d) => <Shot src={clip(CLIP.cafe)} kind="video" dur={d} zoom={[1.0, 1.1]} focus="50% 30%" grade={G} fadeIn={5} fadeOut={5} />)}
          {cut('m3', cMer.start + 1.8, cU.start + 0.1, (d) => <Shot src={clip(CLIP.manager)} kind="video" dur={d} zoom={[1.0, 1.1]} focus="50% 28%" grade={G} fadeIn={5} fadeOut={8} />)}

          {/* Appel à l'action puis écran final sobre */}
          <Sequence from={s(cU.start - 0.1)}>
            <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 42%, #3a2a1c 0%, ${COLORS.noir} 60%, #0a0807 100%)` }} />
            <GoldDust count={30} opacity={0.7} />
          </Sequence>
          <SyncTitle id="s_url" text="Faites-vous référencer gratuitement" range={[0, 3]} sceneStart={0} until={cW.start - 0.05} size={isV ? 96 : 92} weight={700}
            style={{ top: isV ? 470 : 170, left: 60, right: 60 }} />
          <UrlPill at={s(urlWord - 0.15)} until={s(cW.start - 0.05)} size={isV ? 66 : 64} style={{ top: isV ? 880 : 400 }} />
          <Sequence from={s(cW.start - 0.1)}>
            <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 40%, #3a2a1c 0%, ${COLORS.noir} 58%, #0a0807 100%)` }} />
            <GoldDust count={34} opacity={0.75} />
            <LogoReveal at={s(0.15)} width={isV ? 800 : 640} style={{ left: (pic.w - (isV ? 800 : 640)) / 2, top: isV ? 400 : 120 }} />
          </Sequence>
          <SyncTitle id="s_slogan" text="L’annuaire qui fait la différence." sceneStart={0} until={TOTAL_SECONDS} size={isV ? 58 : 52} italic weight={400}
            style={{ top: isV ? 740 : 360, left: 60, right: 60 }} />
          <UrlPill at={s(cS.start + 0.2)} until={s(TOTAL_SECONDS) + 5} size={isV ? 52 : 48} style={{ top: isV ? 900 : 455 }} />
          <Socials at={s(cS.end + 0.3)} y={isV ? 1080 : 620} />

          {/* Éclats de lumière aux coupes importantes */}
          <Leak t={2.9} />
          <Leak t={4.8} side="r" />
          <Leak t={cRes.start} />
          <Leak t={cG.start} side="r" />
          <Leak t={cC.start} />
          <Leak t={word('établissement')} side="r" dur={26} />
          <Leak t={cD.start - 0.1} dur={30} />
          <Leak t={cP.start} side="r" />
          <Leak t={cMer.start} />
          <Leak t={cW.start} dur={30} side="r" />

          {/* Étalonnage : ombres froides, hautes lumières chaudes ; vignettage */}
          <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(8,34,44,.30) 0%, rgba(0,0,0,0) 40%, rgba(70,34,6,.28) 100%)', mixBlendMode: 'soft-light' }} />
          <AbsoluteFill style={{ boxShadow: 'inset 0 0 220px rgba(0,0,0,.55)' }} />
        </div>

        {/* filets dorés de la fenêtre cinéma */}
        <div style={{ position: 'absolute', left: 0, right: 0, top: pic.y - 1, height: 1, background: 'rgba(196,154,69,.55)' }} />
        <div style={{ position: 'absolute', left: 0, right: 0, top: pic.y + pic.h, height: 1, background: 'rgba(196,154,69,.55)' }} />

        {/* petit logo dans la bande haute, après la révélation */}
        <LogoBar from={s(cM.start - 0.2)} to={s(cW.start - 0.1)} top={logoTop} w={isV ? 230 : 170} />

        {/* ─────────── BANDES : titres et sous-titres synchronisés sur la voix ─────────── */}
        <SyncTitle id="s_benin" text="LE BÉNIN…" range={[0, 2]} sceneStart={0} until={word('une')} size={isV ? 118 : 130} weight={600} spacing={0.14} style={{ top: pic.y + pic.h * 0.4, paddingLeft: '0.14em' }} />
        <Cap id="s_benin" text="Une terre de richesses, de rencontres et d’opportunités." range={[2, 10]} until={cB.end + 0.4} />
        <Cap id="s_hotel" text="Un hôtel qui accueille." until={cRes.start - 0.04} />
        <Cap id="s_resto" text="Un restaurant qui fait découvrir ses saveurs." until={cG.start - 0.04} />
        <Cap id="s_guide" text="Un guide qui transmet son histoire." until={cC.start - 0.04} />
        <Cap id="s_chauffeur" text="Un chauffeur qui facilite le voyage." until={cE.start - 0.04} />
        <Cap id="s_etsi" text="Et si votre établissement pouvait être plus facilement découvert ?" until={cD.start - 0.04} />
        <Cap id="s_decouvrez" text="Découvrez Welcome to benin." until={cM.start - 0.04} />
        <Cap id="s_magazine" text="Le magazine-pays et l’annuaire marchand du Bénin." until={cCat.start - 0.04} />
        <Cap id="s_rejoignez" text="Rejoignez l’annuaire, et faites-vous référencer gratuitement, après vérification de votre établissement." until={cPub.start - 0.04} />
        <Cap id="s_publics" text="Faites découvrir votre savoir-faire à ceux qui préparent leur venue au Bénin." range={[3, 15]} until={cMer.start - 0.04} />
        <Cap id="s_merite" text="Votre établissement mérite d’être découvert." until={cU.start - 0.04} />

        <Cinema grain={0.15} />
        <AudioTrack />
      </AbsoluteFill>
    </FontGate>
  );
};

const LogoBar: React.FC<{ from: number; to: number; top: number; w: number }> = ({ from, to, top, w }) => {
  const f = useCurrentFrame();
  const p = prog(f, from, 18) * (1 - prog(f, to - 10, 10));
  if (p <= 0) return null;
  return <Img src={staticFile(LOGO)} style={{ position: 'absolute', left: '50%', marginLeft: -w / 2, top, width: w, opacity: p * 0.95, filter: 'drop-shadow(0 0 12px rgba(196,154,69,.4))' }} />;
};
