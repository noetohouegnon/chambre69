import type {
  AfricanExchangeOverview,
  MarketAsset,
  PricePoint,
  ProviderCoverageInfo,
} from '../../../shared/types.ts';
import type { AfricanExchangeAdapter } from './types.ts';

const DEMO_SOURCE_LABEL = 'Jeu de données démo BRVM (statique — non temps réel)';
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

const RAW_BRVM_DEMO_ASSETS: MarketAsset[] = [
  {
    symbol: 'BRVM-C',
    name: 'BRVM Composite',
    region: 'BRVM',
    exchange: 'BRVM Abidjan',
    category: 'INDICE',
    currency: 'XOF',
    price: 274.85,
    change: 1.92,
    changePercent: 0.7,
    dayHigh: 275.4,
    dayLow: 272.6,
    volumeLabel: '1,42 Md XOF',
    marketCapLabel: '9 840 Md XOF',
    sector: 'Indice général UEMOA',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(266.5, [0, 0.4, 0.85, 1.1, 1.45, 1.9, 2.2, 2.41, 3.13]),
  },
  {
    symbol: 'SNTS.BRVM',
    name: 'Sonatel Sénégal',
    region: 'BRVM',
    exchange: 'BRVM Abidjan',
    category: 'ACTION',
    currency: 'XOF',
    price: 23850,
    change: 250,
    changePercent: 1.06,
    dayHigh: 23950,
    dayLow: 23550,
    volumeLabel: '18 420 titres',
    marketCapLabel: '2 385 Md XOF',
    sector: 'Télécommunications',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(23100, [0, 0.3, 0.65, 1.1, 1.4, 1.8, 2.0, 2.16, 3.25]),
  },
  {
    symbol: 'ORAC.BRVM',
    name: 'Orange Côte d’Ivoire',
    region: 'BRVM',
    exchange: 'BRVM Abidjan',
    category: 'ACTION',
    currency: 'XOF',
    price: 16400,
    change: 145,
    changePercent: 0.89,
    dayHigh: 16500,
    dayLow: 16200,
    volumeLabel: '11 980 titres',
    marketCapLabel: '2 470 Md XOF',
    sector: 'Télécommunications',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(15980, [0, 0.25, 0.5, 0.9, 1.2, 1.45, 1.6, 1.72, 2.63]),
  },
  {
    symbol: 'ECOC.BRVM',
    name: 'Ecobank Côte d’Ivoire',
    region: 'BRVM',
    exchange: 'BRVM Abidjan',
    category: 'ACTION',
    currency: 'XOF',
    price: 8950,
    change: -45,
    changePercent: -0.5,
    dayHigh: 9025,
    dayLow: 8910,
    volumeLabel: '9 310 titres',
    marketCapLabel: '492 Md XOF',
    sector: 'Services financiers',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(9040, [0, 0.1, -0.2, -0.35, -0.15, -0.4, -0.6, -0.5, -1.0]),
  },
  {
    symbol: 'PALC.BRVM',
    name: 'Palm Côte d’Ivoire',
    region: 'BRVM',
    exchange: 'BRVM Abidjan',
    category: 'ACTION',
    currency: 'XOF',
    price: 5340,
    change: 80,
    changePercent: 1.52,
    dayHigh: 5375,
    dayLow: 5250,
    volumeLabel: '14 600 titres',
    marketCapLabel: '82 Md XOF',
    sector: 'Agro-industrie',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(5120, [0, 0.6, 1.1, 1.35, 1.8, 2.1, 2.4, 2.73, 4.3]),
  },
  {
    symbol: 'USDXOF',
    name: 'USD / XOF (Franc CFA)',
    region: 'BRVM',
    exchange: 'Zone UEMOA',
    category: 'DEVISE',
    currency: 'XOF',
    price: 622.25,
    change: 1.05,
    changePercent: 0.17,
    dayHigh: 623.5,
    dayLow: 620.3,
    volumeLabel: 'Parité fixe EUR/XOF',
    sector: 'Change UEMOA',
    isDemo: true,
    dataSourceLabel: DEMO_SOURCE_LABEL,
    lastUpdated: DEMO_REFERENCE_TIMESTAMP,
    history: buildSeries(618.2, [0, 0.1, 0.25, 0.18, 0.35, 0.42, 0.4, 0.48, 0.65]),
  },
];

export const BRVM_DEMO_ASSETS: MarketAsset[] = RAW_BRVM_DEMO_ASSETS.map((asset) => ({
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

export class BrvmMarketAdapter implements AfricanExchangeAdapter {
  readonly region = 'BRVM' as const;
  readonly exchangeCode = 'BRVM' as const;
  readonly name = 'Adaptateur BRVM (Abidjan — UEMOA)';

  getDemoAssets(): MarketAsset[] {
    return BRVM_DEMO_ASSETS;
  }

  getCoverage(mode: 'demo' | 'live'): ProviderCoverageInfo {
    if (mode === 'demo') {
      return {
        exchangeOrScope: 'BRVM',
        connected: false,
        isDemo: true,
        coverageStatus: 'demo',
        freshnessStatus: 'DEMO',
        freshnessLabel: 'Jeu de données démo (04 déc. 2026)',
        lastSyncAt: DEMO_REFERENCE_TIMESTAMP,
        supportedSymbolsCount: BRVM_DEMO_ASSETS.length,
        totalTrackedCount: BRVM_DEMO_ASSETS.length,
        note: 'Données de démonstration statiques BRVM. Aucun flux boursier UEMOA direct connecté.',
        limitations: [
          'Cours de démonstration statiques uniquement.',
          'Aucun connecteur API officiel BRVM gratuit vérifié disponible sans licence fournisseur (zéro scraping).',
        ],
      };
    }

    return {
      exchangeOrScope: 'BRVM',
      connected: false,
      isDemo: false,
      coverageStatus: 'unconnected',
      freshnessStatus: 'UNAVAILABLE',
      freshnessLabel: 'Non connecté',
      lastSyncAt: 'Non synchronisé',
      supportedSymbolsCount: 0,
      totalTrackedCount: BRVM_DEMO_ASSETS.length,
      licenseRestriction:
        'BRVM ne propose pas d’API publique gratuite : les flux officiels (fin de séance, différé 15 min, FIX) sont soumis à licence commerciale.',
      note: 'Flux temps réel BRVM non implémenté / non connecté (budget 0 FCFA, aucun scraping). Aucune cotation en direct prétendue.',
      limitations: [
        'Requiert un flux partenaire licencié BRVM (licence commerciale officielle ou distributeur agréé).',
        'Aucune cotation BRVM n’est fabriquée ou substituée en mode réel.',
      ],
    };
  }

  getDemoOverview(): AfricanExchangeOverview {
    return {
      code: 'BRVM',
      fullName: 'Bourse Régionale des Valeurs Mobilières',
      countryOrZone: 'UEMOA (8 pays d’Afrique de l’Ouest)',
      city: 'Abidjan, Côte d’Ivoire',
      currency: 'XOF',
      benchmarkSymbol: 'BRVM-C',
      benchmarkName: 'BRVM Composite',
      benchmarkValue: 274.85,
      benchmarkChangePercent: 0.7,
      tradingHours: '09h45 – 14h30 GMT',
      marketStatusLabel: 'Jeu de données démo',
      totalMarketCapLabel: '9 840 Md XOF (~15,8 Md USD)',
      macroHighlights: [
        'Croissance UEMOA projetée autour de 6,1 % portée par les infrastructures et les télécoms.',
        'Parité fixe EUR/XOF offrant une stabilité de change appréciée des institutionnels.',
        'Forte concentration sur les valeurs télécoms (Sonatel, Orange CI) et bancaires régionales.',
      ],
      isDemo: true,
      dataSourceLabel: DEMO_SOURCE_LABEL,
      coverage: this.getCoverage('demo'),
      assets: BRVM_DEMO_ASSETS.filter((a) => a.category !== 'DEVISE'),
    };
  }

  async getLiveOverview(): Promise<AfricanExchangeOverview> {
    throw new Error(
      'Fournisseur BRVM temps réel non connecté : aucun connecteur officiel BRVM implémenté pour le moment.'
    );
  }
}
