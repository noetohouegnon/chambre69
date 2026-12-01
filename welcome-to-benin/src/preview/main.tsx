import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Player, PlayerRef } from '@remotion/player';
import { WTB } from '../WTB';
import { FPS, SCENES, TOTAL_FRAMES, s } from '../config/timeline';

/**
 * Prévisualisation navigateur — OUTIL DE PRODUCTION (n'apparaît jamais dans la vidéo exportée).
 * Lecture, pause, reprise, retour au début, progression, navigation entre scènes, bascule 9:16 / 16:9.
 */
const App: React.FC = () => {
  const ref = useRef<PlayerRef>(null);
  const [vertical, setVertical] = useState(true);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const p = ref.current;
    if (!p) return;
    const onF = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    p.addEventListener('frameupdate', onF as never);
    p.addEventListener('play', onPlay);
    p.addEventListener('pause', onPause);
    return () => {
      p.removeEventListener('frameupdate', onF as never);
      p.removeEventListener('play', onPlay);
      p.removeEventListener('pause', onPause);
    };
  }, [vertical]);

  const cur = [...SCENES].reverse().find((sc) => frame >= s(sc.start)) ?? SCENES[0];
  const btn: React.CSSProperties = { background: '#38271F', color: '#F5F0E6', border: '1px solid #C49A45', borderRadius: 8, padding: '10px 16px', cursor: 'pointer', fontSize: 15 };
  const w = vertical ? 405 : 960;
  const h = vertical ? 720 : 540;

  return (
    <div style={{ maxWidth: 1040, margin: '0 auto', padding: 24 }}>
      <h1 style={{ fontFamily: 'Georgia,serif', fontWeight: 400, color: '#C49A45' }}>Welcome to benin — prévisualisation</h1>
      <p style={{ opacity: .7, marginTop: -8 }}>Outil de production · ne fait pas partie du film exporté.</p>
      <div style={{ display: 'flex', justifyContent: 'center', background: '#000', padding: 12, borderRadius: 12 }}>
        <Player
          key={String(vertical)}
          ref={ref}
          component={WTB}
          compositionWidth={vertical ? 1080 : 1920}
          compositionHeight={vertical ? 1920 : 1080}
          durationInFrames={TOTAL_FRAMES}
          fps={FPS}
          style={{ width: w, height: h }}
          controls={false}
          clickToPlay={false}
        />
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <button style={btn} onClick={() => ref.current?.toggle()}>{playing ? '⏸ Pause' : '▶ Lecture / Reprise'}</button>
        <button style={btn} onClick={() => { ref.current?.seekTo(0); ref.current?.pause(); }}>⏮ Début</button>
        <button style={btn} onClick={() => setVertical((v) => !v)}>Format : {vertical ? '9:16 vertical' : '16:9 horizontal'}</button>
        <span style={{ marginLeft: 'auto', fontVariantNumeric: 'tabular-nums' }}>{(frame / FPS).toFixed(1)} s / {TOTAL_FRAMES / FPS} s</span>
      </div>
      <input type="range" min={0} max={TOTAL_FRAMES - 1} value={frame} style={{ width: '100%', marginTop: 12, accentColor: '#C49A45' }}
        onChange={(e) => ref.current?.seekTo(Number(e.target.value))} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
        {SCENES.map((sc) => (
          <button key={sc.id} style={{ ...btn, background: sc.id === cur.id ? '#C49A45' : '#38271F', color: sc.id === cur.id ? '#171411' : '#F5F0E6' }}
            onClick={() => ref.current?.seekTo(s(sc.start))}>
            {sc.label}
          </button>
        ))}
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(<App />);
