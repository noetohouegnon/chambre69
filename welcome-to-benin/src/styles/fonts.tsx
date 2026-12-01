import React, { useEffect, useState } from 'react';
import { continueRender, delayRender, staticFile } from 'remotion';

const FACES: [string, string, string, string][] = [
  ['Petrona', '400', 'normal', 'petrona-latin-400-normal.woff2'],
  ['Petrona', '400', 'italic', 'petrona-latin-400-italic.woff2'],
  ['Petrona', '600', 'normal', 'petrona-latin-600-normal.woff2'],
  ['Petrona', '600', 'italic', 'petrona-latin-600-italic.woff2'],
  ['Petrona', '700', 'normal', 'petrona-latin-700-normal.woff2'],
  ['Sora', '300', 'normal', 'sora-latin-300-normal.woff2'],
  ['Sora', '400', 'normal', 'sora-latin-400-normal.woff2'],
  ['Sora', '600', 'normal', 'sora-latin-600-normal.woff2'],
];

/** Charge Petrona (accroches) et Sora (textes secondaires) depuis /public/fonts — aucun réseau requis. */
export const FontGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [handle] = useState(() => delayRender('fonts'));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    Promise.all(
      FACES.map(async ([family, weight, style, file]) => {
        const f = new FontFace(family, `url(${staticFile(`fonts/${file}`)}) format("woff2")`, { weight, style });
        await f.load();
        (document.fonts as unknown as { add(f: FontFace): void }).add(f);
      }),
    )
      .catch((e) => console.error('font load', e))
      .finally(() => {
        setReady(true);
        continueRender(handle);
      });
  }, [handle]);
  return <>{ready ? children : null}</>;
};
