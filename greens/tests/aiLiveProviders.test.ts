import assert from 'node:assert/strict';
import test from 'node:test';
import { loadEnvFiles } from '../src/server/config/loadEnv.ts';
import { GeminiAnalysisService } from '../src/server/services/ai/geminiService.ts';
import type { MarketAsset, NewsArticle } from '../src/shared/types.ts';

loadEnvFiles();

const SAMPLE_ASSET: MarketAsset = {
  symbol: 'SPY',
  name: 'SPDR S&P 500 ETF',
  region: 'GLOBAL',
  exchange: 'NYSE Arca',
  category: 'INDICE',
  currency: 'USD',
  price: 598.4,
  change: 2.1,
  changePercent: 0.35,
  dayHigh: 600.0,
  dayLow: 595.2,
  volumeLabel: '42M titres',
  isDemo: true,
  dataSourceLabel: 'Démo',
  lastUpdated: '2026-12-04T10:00:00Z',
  history: [
    { date: '2026-12-01', value: 594.0 },
    { date: '2026-12-04', value: 598.4 },
  ],
};

const SAMPLE_NEWS: NewsArticle[] = [
  {
    id: 'live-smoke-1',
    title: 'Macroéconomie américaine : maintien des taux directeurs et modération de l inflation',
    summary: 'Synthèse factuelle des annonces monétaires récentes.',
    source: 'Source de test',
    publishedAt: '2026-12-04T09:00:00Z',
    url: 'https://example.com/macro-rates',
    region: 'GLOBAL',
    relatedSymbols: ['SPY'],
    sentimentTag: 'Neutre',
    isDemo: true,
  },
];

const aliasGeminiKey = process.env.MY_GEMINI_API_KEY?.trim();
const primaryGeminiKey = process.env.GEMINI_API_KEY?.trim();
const geminiKey =
  (aliasGeminiKey && aliasGeminiKey !== 'MY_GEMINI_API_KEY' ? aliasGeminiKey : undefined) ??
  (primaryGeminiKey && primaryGeminiKey !== 'MY_GEMINI_API_KEY' ? primaryGeminiKey : undefined);
const hasRealGeminiKey = Boolean(geminiKey);

test(
  'Test réel API Gemini : produit une analyse structurée valide avec gemini-4-hydrogen',
  { skip: !hasRealGeminiKey ? 'GEMINI_API_KEY réel absent : test live Gemini ignoré.' : false },
  async () => {
    const gemini = new GeminiAnalysisService();
    const res = await gemini.analyze({
      request: { symbol: 'SPY', horizon: 'court_terme', focus: 'macro' },
      asset: SAMPLE_ASSET,
      relatedNews: SAMPLE_NEWS,
      newsDataMode: 'demo',
    });
    assert.equal(res.status, 'success', res.errorMessage);
    assert.ok(res.executiveSummary && res.executiveSummary.length > 10);
  }
);
