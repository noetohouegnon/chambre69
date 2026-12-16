import type { DataSourceMode } from '../../../shared/types.ts';
import { DemoMarketProvider } from './demoMarketProvider.ts';
import { LiveMarketProvider } from './liveMarketProvider.ts';
import type { MarketDataProvider } from './types.ts';

const demoProvider = new DemoMarketProvider();
const liveProvider = new LiveMarketProvider();

export function getMarketProvider(mode: DataSourceMode): MarketDataProvider {
  if (mode === 'live') {
    return liveProvider;
  }
  return demoProvider;
}

export function getDemoMarketProvider(): DemoMarketProvider {
  return demoProvider;
}

export function getLiveMarketProvider(): LiveMarketProvider {
  return liveProvider;
}
