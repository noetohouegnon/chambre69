import React from 'react';
import { Composition } from 'remotion';
import { WTB } from './WTB';
import { Film } from './film/Film';
import { FPS, TOTAL_FRAMES } from './config/timeline';

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="WTB-Vertical" component={WTB} width={1080} height={1920} fps={FPS} durationInFrames={TOTAL_FRAMES} />
    <Composition id="WTB-Horizontal" component={WTB} width={1920} height={1080} fps={FPS} durationInFrames={TOTAL_FRAMES} />
    <Composition id="FILM-Vertical" component={Film} width={1080} height={1920} fps={FPS} durationInFrames={TOTAL_FRAMES} />
    <Composition id="FILM-Horizontal" component={Film} width={1920} height={1080} fps={FPS} durationInFrames={TOTAL_FRAMES} />
  </>
);
