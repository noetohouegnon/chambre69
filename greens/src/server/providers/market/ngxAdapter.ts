import type {
  AfricanExchangeOverview,
  MarketAsset,
  PricePoint,
  ProviderCoverageInfo,
} from '../../../shared/types.ts';
import type { AfricanExchangeAdapter } from './types.ts';

const DEMO_SOURCE_LABEL = 'Jeu de données démo NGX (statique — non temps réel)';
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

const RAW_NGX_DEMO_ASSETS: MarketAsset[] = [
  {
    symbol: 'NGX-ASI',
    name: 'NGX All-Share Index',
    region: 'NGX',
    exchange: 'NGX Lagos',
    category: 'INDICE',
    currency: 'NGN',
    price: 98412.6,
    change: 524.1,
    changePercent: 0.54,
    dayHigh: 98690.0,
    dayLow: 97810.4,
    volumeLabel: '412 M titres',
    marketCapLabel: '59 600 Md NGN',
    sector: 'Indice général Nigeria',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(96200, [0, 0.35, 0.72, 0.9, 1.25, 1.48, 1.62, 1.75, 2.3]),
  },
  {
    symbol: 'DANGCEM.NGX',
    name: 'Dangote Cement Plc',
    region: 'NGX',
    exchange: 'NGX Lagos',
    category: 'ACTION',
    currency: 'NGN',
    price: 478.8,
    change: 4.2,
    changePercent: 0.88,
    dayHigh: 482.0,
    dayLow: 473.5,
    volumeLabel: '3,8 M titres',
    marketCapLabel: '8 158 Md NGN',
    sector: 'Matériaux & Ciment',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(464, [0, 0.4, 0.9, 1.2, 1.6, 1.9, 2.1, 2.28, 3.19]),
  },
  {
    symbol: 'MTNN.NGX',
    name: 'MTN Nigeria Comm.',
    region: 'NGX',
    exchange: 'NGX Lagos',
    category: 'ACTION',
    currency: 'NGN',
    price: 184.5,
    change: -2.1,
    changePercent: -1.13,
    dayHigh: 188.0,
    dayLow: 183.2,
    volumeLabel: '6,4 M titres',
    marketCapLabel: '3 873 Md NGN',
    sector: 'Télécommunications',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(191, [0, -0.5, -1.1, -0.8, -1.6, -1.9, -2.1, -2.3, -3.4]),
  },
  {
    symbol: 'ZENITHBANK.NGX',
    name: 'Zenith Bank Plc',
    region: 'NGX',
    exchange: 'NGX Lagos',
    category: 'ACTION',
    currency: 'NGN',
    price: 44.65,
    change: 0.75,
    changePercent: 1.71,
    dayHigh: 45.1,
    dayLow: 43.8,
    volumeLabel: '28,9 M titres',
    marketCapLabel: '1 402 Md NGN',
    sector: 'Banque & Finance',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(42.5, [0, 0.6, 1.2, 1.9, 2.4, 2.8, 3.1, 3.29, 5.06]),
  },
];

export const NGX_DEMO_ASSETS: MarketAsset[] = RAW_NGX_DEMO_ASSETS.map((asset) => ({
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

export class NgxMarketAdapter implements AfricanExchangeAdapter {
  readonly region = 'NGX' as const;
  readonly exchangeCode = 'NGX' as const;
  readonly name = 'Adaptateur NGX (Lagos — Nigeria)';

  getDemoAssets(): MarketAsset[] {
    return NGX_DEMO_ASSETS;
  }

  getCoverage(mode: 'demo' | 'live'): ProviderCoverageInfo {
    if (mode === 'demo') {
      return {
        exchangeOrScope: 'NGX',
        connected: false,
        isDemo: true,
        coverageStatus: 'demo',
        freshnessStatus: 'DEMO',
        freshnessLabel: 'Jeu de données démo (04 déc. 2026)',
        lastSyncAt: DEMO_REFERENCE_TIMESTAMP,
        supportedSymbolsCount: NGX_DEMO_ASSETS.length,
        totalTrackedCount: NGX_DEMO_ASSETS.length,
        note: 'Données de démonstration statiques NGX. Aucun flux boursier nigérian direct connecté.',
        limitations: [
          'Cours de démonstration statiques uniquement.',
          'Aucun connecteur API officiel NGX gratuit vérifié disponible sans licence (zéro scraping).',
        ],
      };
    }

    return {
      exchangeOrScope: 'NGX',
      connected: false,
      isDemo: false,
      coverageStatus: 'unconnected',
      freshnessStatus: 'UNAVAILABLE',
      freshnessLabel: 'Non connecté',
      lastSyncAt: 'Non synchronisé',
      supportedSymbolsCount: 0,
      totalTrackedCount: NGX_DEMO_ASSETS.length,
      licenseRestriction:
        'L’API officielle NGX Market Data (marketdataapiv3.ngxgroup.com) exige un contrat commercial Schedule 5 et une redevance annuelle (aucun accès gratuit).',
      note: 'Flux temps réel NGX non implémenté / non connecté (budget 0 FCFA, aucun scraping). Aucune cotation en direct prétendue.',
      limitations: [
        'Requiert un flux de marché NGX sous licence commerciale officielle.',
        'Aucune cotation NGX n’est fabriquée ou substituée en mode réel.',
      ],
    };
  }

  getDemoOverview(): AfricanExchangeOverview {
    return {
      code: 'NGX',
      fullName: 'Nigerian Exchange Group',
      countryOrZone: 'Nigeria',
      city: 'Lagos, Nigeria',
      currency: 'NGN',
      benchmarkSymbol: 'NGX-ASI',
      benchmarkName: 'NGX All-Share Index',
      benchmarkValue: 98412.6,
      benchmarkChangePercent: 0.54,
      tradingHours: '10h00 – 14h30 WAT',
      marketStatusLabel: 'Jeu de données démo',
      totalMarketCapLabel: '59 600 Md NGN (~36,1 Md USD)',
      macroHighlights: [
        'Recapitalisation bancaire en cours soutenant l’intérêt pour les banques Tier-1.',
        'Volatilité persistante du Naira (NGN) impactant les dettes en devises des opérateurs télécoms.',
        'Rendements nominaux élevés des bons du Trésor concurrençant les flux actions.',
      ],
      isDemo: true,
      dataSourceLabel: DEMO_SOURCE_LABEL,
      coverage: this.getCoverage('demo'),
      assets: NGX_DEMO_ASSETS,
    };
  }

  async getLiveOverview(): Promise<AfricanExchangeOverview> {
    throw new Error(
      'Fournisseur NGX temps réel non connecté : aucun connecteur officiel NGX implémenté pour le moment.'
    );
  }
}
