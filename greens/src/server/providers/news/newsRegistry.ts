import type { DataSourceMode } from '../../../shared/types.ts';
import { DemoNewsProvider } from './demoNewsProvider.ts';
import { LiveNewsProvider } from './liveNewsProvider.ts';
import type { NewsProvider } from './types.ts';

const demoNews = new DemoNewsProvider();
const liveNews = new LiveNewsProvider();

export function getNewsProvider(mode: DataSourceMode): NewsProvider {
  if (mode === 'live') {
    return liveNews;
  }
  return demoNews;
}

export function getDemoNewsProvider(): DemoNewsProvider {
  return demoNews;
}

export function getLiveNewsProvider(): LiveNewsProvider {
  return liveNews;
}
