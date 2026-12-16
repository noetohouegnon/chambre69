import type {
  AfricanExchangeOverview,
  MarketAsset,
  PricePoint,
  ProviderCoverageInfo,
} from '../../../shared/types.ts';
import type { AfricanExchangeAdapter } from './types.ts';

const DEMO_SOURCE_LABEL = 'Jeu de données démo JSE (statique — non temps réel)';
const DEMO_REFERENCE_TIMESTAMP = '2026-12-04T09:30:00Z';

function buildSeries(base: number, deltas: number[]): PricePoint[] {
  const dates = [
    '24 Nov',
    '25 Nov',
    '26 Nov',
    '27 Nov',
    '28 Nov',
    '01 Déc',
    '02 Déc',
    '03 Déc',
    '04 Déc',
  ];
  return deltas.map((pct, idx) => ({
    date: dates[idx] ?? `J+${idx}`,
    value: Number((base * (1 + pct / 100)).toFixed(2)),
    volume: 100 + idx * 14 + Math.round(Math.abs(pct) * 22),
  }));
}

const RAW_JSE_DEMO_ASSETS: MarketAsset[] = [
  {
    symbol: 'JTOPI',
    name: 'FTSE/JSE Top 40',
    region: 'JSE',
    exchange: 'JSE Johannesburg',
    category: 'INDICE',
    currency: 'ZAR',
    price: 77420.5,
    change: 312.8,
    changePercent: 0.41,
    dayHigh: 77680.0,
    dayLow: 77015.0,
    volumeLabel: '21,4 Md ZAR',
    marketCapLabel: '18 900 Md ZAR',
    sector: 'Indice grandes caps Afrique du Sud',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(76100, [0, 0.25, 0.48, 0.7, 0.92, 1.15, 1.05, 1.32, 1.73]),
  },
  {
    symbol: 'NPN.JSE',
    name: 'Naspers Limited',
    region: 'JSE',
    exchange: 'JSE Johannesburg',
    category: 'ACTION',
    currency: 'ZAR',
    price: 4185.0,
    change: 52.4,
    changePercent: 1.27,
    dayHigh: 4210.0,
    dayLow: 4120.0,
    volumeLabel: '910k titres',
    marketCapLabel: '742 Md ZAR',
    sector: 'Technologie & Holdings',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(4010, [0, 0.6, 1.2, 1.7, 2.1, 2.6, 2.8, 3.05, 4.36]),
  },
  {
    symbol: 'SBK.JSE',
    name: 'Standard Bank Group',
    region: 'JSE',
    exchange: 'JSE Johannesburg',
    category: 'ACTION',
    currency: 'ZAR',
    price: 238.4,
    change: 1.9,
    changePercent: 0.8,
    dayHigh: 240.1,
    dayLow: 235.8,
    volumeLabel: '3,2 M titres',
    marketCapLabel: '398 Md ZAR',
    sector: 'Banque panafricaine',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(231.5, [0, 0.4, 0.75, 1.1, 1.45, 1.8, 1.95, 2.16, 2.98]),
  },
  {
    symbol: 'MTN.JSE',
    name: 'MTN Group Limited',
    region: 'JSE',
    exchange: 'JSE Johannesburg',
    category: 'ACTION',
    currency: 'ZAR',
    price: 94.2,
    change: -0.85,
    changePercent: -0.89,
    dayHigh: 95.6,
    dayLow: 93.7,
    volumeLabel: '5,1 M titres',
    marketCapLabel: '177 Md ZAR',
    sector: 'Télécommunications',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(96.4, [0, -0.3, -0.6, -0.9, -1.2, -1.1, -1.35, -1.4, -2.28]),
  },
];

export const JSE_DEMO_ASSETS: MarketAsset[] = RAW_JSE_DEMO_ASSETS.map((asset) => ({
  ...asset,
  sessionDate: '2026-12-04',
  sourceTimestamp: DEMO_REFERENCE_TIMESTAMP,
  fetchedAt: DEMO_REFERENCE_TIMESTAMP,
  provider: 'GREENS Démo (Statique)',
  dataType: 'demo_snapshot' as const,
  freshnessStatus: 'DEMO' as const,
  validationStatus: 'VALID' as const,
  validationIssues: [],
}));

export class JseMarketAdapter implements AfricanExchangeAdapter {
  readonly region = 'JSE' as const;
  readonly exchangeCode = 'JSE' as const;
  readonly name = 'Adaptateur JSE (Johannesburg — Afrique du Sud)';

  getDemoAssets(): MarketAsset[] {
    return JSE_DEMO_ASSETS;
  }

  getCoverage(mode: 'demo' | 'live'): ProviderCoverageInfo {
    if (mode === 'demo') {
      return {
        exchangeOrScope: 'JSE',
        connected: false,
        isDemo: true,
        coverageStatus: 'demo',
        freshnessStatus: 'DEMO',
        freshnessLabel: 'Jeu de données démo (04 déc. 2026)',
        lastSyncAt: DEMO_REFERENCE_TIMESTAMP,
        supportedSymbolsCount: JSE_DEMO_ASSETS.length,
        totalTrackedCount: JSE_DEMO_ASSETS.length,
        note: 'Données de démonstration statiques JSE. Aucun flux boursier sud-africain direct connecté.',
        limitations: [
          'Cours de démonstration statiques uniquement.',
          'Aucun flux officiel JSE connecté sans licence fournisseur (zéro scraping).',
        ],
      };
    }

    return {
      exchangeOrScope: 'JSE',
      connected: false,
      isDemo: false,
      coverageStatus: 'unconnected',
      freshnessStatus: 'UNAVAILABLE',
      freshnessLabel: 'Non connecté',
      lastSyncAt: 'Non synchronisé',
      supportedSymbolsCount: 0,
      totalTrackedCount: JSE_DEMO_ASSETS.length,
      licenseRestriction:
        'Les API officielles JSE (DataAPI / Market Data Connect) exigent un contrat de distribution JDA payant sans palier gratuit public.',
      note: 'Flux temps réel JSE non implémenté / non connecté (budget 0 FCFA, aucun scraping). Aucune cotation en direct prétendue.',
      limitations: [
        'Requiert un flux JSE officiel sous licence payante.',
        'Aucune cotation JSE n’est fabriquée ou substituée en mode réel.',
      ],
    };
  }

  getDemoOverview(): AfricanExchangeOverview {
    return {
      code: 'JSE',
      fullName: 'Johannesburg Stock Exchange',
      countryOrZone: 'Afrique du Sud',
      city: 'Johannesburg, Afrique du Sud',
      currency: 'ZAR',
      benchmarkSymbol: 'JTOPI',
      benchmarkName: 'FTSE/JSE Top 40',
      benchmarkValue: 77420.5,
      benchmarkChangePercent: 0.41,
      tradingHours: '09h00 – 17h00 SAST',
      marketStatusLabel: 'Jeu de données démo',
      totalMarketCapLabel: '18 900 Md ZAR (~1 045 Md USD)',
      macroHighlights: [
        'Place financière la plus liquide du continent avec une forte présence minière et technologique.',
        'Sensibilité directe aux prix de l’or, du platine et à la demande chinoise.',
        'Stabilisation progressive du réseau électrique (Eskom) soutenant le sentiment domestique.',
      ],
      isDemo: true,
      dataSourceLabel: DEMO_SOURCE_LABEL,
      coverage: this.getCoverage('demo'),
      assets: JSE_DEMO_ASSETS,
    };
  }

  async getLiveOverview(): Promise<AfricanExchangeOverview> {
    throw new Error(
      'Fournisseur JSE temps réel non connecté : aucun connecteur officiel JSE implémenté pour le moment.'
    );
  }
}
