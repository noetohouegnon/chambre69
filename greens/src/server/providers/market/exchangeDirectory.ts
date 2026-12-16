import type {
  ExchangeDirectoryEntry,
  GlobalGeographicRegion,
  GlobalMarketsDirectoryPayload,
  MarketAsset,
  MarketDataStatus,
  ProviderAuditEntry,
  TrackedInstrumentEntry,
} from '../../../shared/types.ts';
import { BrvmMarketAdapter } from './brvmAdapter.ts';
import { DemoMarketProvider } from './demoMarketProvider.ts';
import { defaultFinnhubAdapter } from './finnhubAdapter.ts';
import { defaultFmpAdapter } from './fmpAdapter.ts';
import { defaultFrankfurterAdapter } from './frankfurterMarketAdapter.ts';
import { defaultFredAdapter } from './fredMarketAdapter.ts';
import {
  defaultImportedDatasetStore,
  type ImportedDatasetStore,
} from './importedDatasetStore.ts';
import { JseMarketAdapter } from './jseAdapter.ts';
import { defaultMarketQuotaGuard } from './marketQuotaGuard.ts';
import { getLiveMarketProvider } from './marketRegistry.ts';
import { NgxMarketAdapter } from './ngxAdapter.ts';
import { defaultOpenExchangeRatesAdapter } from './openExchangeRatesAdapter.ts';

interface StaticExchangeMeta {
  code: string;
  mic: string;
  name: string;
  country: string;
  city: string;
  region: GlobalGeographicRegion;
  currency: string;
  timezone: string;
  openMinutesLocal: number;
  closeMinutesLocal: number;
  tradingDays: number[]; // 1..5 Mon-Fri, 0 Sun
  tradingHoursLocal: string;
  benchmarkSymbol: string;
  benchmarkName: string;
  primaryProviderId: string;
  primaryProviderName: string;
}

const EXCHANGE_CATALOG: StaticExchangeMeta[] = [
  // Amérique du Nord (3)
  {
    code: 'NYSE',
    mic: 'XNYS',
    name: 'New York Stock Exchange',
    country: 'États-Unis',
    city: 'New York',
    region: 'NORTH_AMERICA',
    currency: 'USD',
    timezone: 'America/New_York',
    openMinutesLocal: 9 * 60 + 30,
    closeMinutesLocal: 16 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:30 – 16:00 EST/EDT',
    benchmarkSymbol: 'SPY',
    benchmarkName: 'S&P 500 / SPDR SPY',
    primaryProviderId: 'alpha_vantage',
    primaryProviderName: 'Alpha Vantage (EOD)',
  },
  {
    code: 'NASDAQ',
    mic: 'XNAS',
    name: 'NASDAQ Stock Market',
    country: 'États-Unis',
    city: 'New York',
    region: 'NORTH_AMERICA',
    currency: 'USD',
    timezone: 'America/New_York',
    openMinutesLocal: 9 * 60 + 30,
    closeMinutesLocal: 16 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:30 – 16:00 EST/EDT',
    benchmarkSymbol: 'QQQ',
    benchmarkName: 'NASDAQ 100 / Invesco QQQ',
    primaryProviderId: 'alpha_vantage',
    primaryProviderName: 'Alpha Vantage (EOD)',
  },
  {
    code: 'TSX',
    mic: 'XTSE',
    name: 'Toronto Stock Exchange',
    country: 'Canada',
    city: 'Toronto',
    region: 'NORTH_AMERICA',
    currency: 'CAD',
    timezone: 'America/Toronto',
    openMinutesLocal: 9 * 60 + 30,
    closeMinutesLocal: 16 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:30 – 16:00 EST/EDT',
    benchmarkSymbol: 'USDCAD',
    benchmarkName: 'S&P/TSX & Taux USD/CAD BCE',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (FX) / FMP (Actions)',
  },

  // Europe (6)
  {
    code: 'XPAR',
    mic: 'XPAR',
    name: 'Euronext Paris',
    country: 'France',
    city: 'Paris',
    region: 'EUROPE',
    currency: 'EUR',
    timezone: 'Europe/Paris',
    openMinutesLocal: 9 * 60,
    closeMinutesLocal: 17 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:00 – 17:30 CET/CEST',
    benchmarkSymbol: 'PX1',
    benchmarkName: 'CAC 40',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (FX) · Flux actions non configuré',
  },
  {
    code: 'XAMS',
    mic: 'XAMS',
    name: 'Euronext Amsterdam',
    country: 'Pays-Bas',
    city: 'Amsterdam',
    region: 'EUROPE',
    currency: 'EUR',
    timezone: 'Europe/Amsterdam',
    openMinutesLocal: 9 * 60,
    closeMinutesLocal: 17 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:00 – 17:30 CET/CEST',
    benchmarkSymbol: 'AEX',
    benchmarkName: 'AEX Index',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (FX EUR) · Flux actions payant requis',
  },
  {
    code: 'XLON',
    mic: 'XLON',
    name: 'London Stock Exchange (LSE)',
    country: 'Royaume-Uni',
    city: 'Londres',
    region: 'EUROPE',
    currency: 'GBP',
    timezone: 'Europe/London',
    openMinutesLocal: 8 * 60,
    closeMinutesLocal: 16 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '08:00 – 16:30 GMT/BST',
    benchmarkSymbol: 'UKX',
    benchmarkName: 'FTSE 100',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (GBP) · Flux actions LSE payant requis',
  },
  {
    code: 'XETR',
    mic: 'XETR',
    name: 'Deutsche Börse / Xetra',
    country: 'Allemagne',
    city: 'Francfort',
    region: 'EUROPE',
    currency: 'EUR',
    timezone: 'Europe/Berlin',
    openMinutesLocal: 9 * 60,
    closeMinutesLocal: 17 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:00 – 17:30 CET/CEST',
    benchmarkSymbol: 'DAX',
    benchmarkName: 'DAX 40',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (EUR) · Flux Xetra payant requis',
  },
  {
    code: 'XSWX',
    mic: 'XSWX',
    name: 'SIX Swiss Exchange',
    country: 'Suisse',
    city: 'Zurich',
    region: 'EUROPE',
    currency: 'CHF',
    timezone: 'Europe/Zurich',
    openMinutesLocal: 9 * 60,
    closeMinutesLocal: 17 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:00 – 17:30 CET/CEST',
    benchmarkSymbol: 'USDCHF',
    benchmarkName: 'SMI / Taux USD/CHF BCE',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (CHF)',
  },
  {
    code: 'XMIL',
    mic: 'XMIL',
    name: 'Borsa Italiana',
    country: 'Italie',
    city: 'Milan',
    region: 'EUROPE',
    currency: 'EUR',
    timezone: 'Europe/Rome',
    openMinutesLocal: 9 * 60,
    closeMinutesLocal: 17 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:00 – 17:30 CET/CEST',
    benchmarkSymbol: 'FTSEMIB',
    benchmarkName: 'FTSE MIB',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (EUR) · Flux actions payant requis',
  },

  // Asie & Pacifique (7)
  {
    code: 'XTKS',
    mic: 'XTKS',
    name: 'Tokyo Stock Exchange (TSE)',
    country: 'Japon',
    city: 'Tokyo',
    region: 'ASIA_PACIFIC',
    currency: 'JPY',
    timezone: 'Asia/Tokyo',
    openMinutesLocal: 9 * 60,
    closeMinutesLocal: 15 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:00 – 15:30 JST',
    benchmarkSymbol: 'N225',
    benchmarkName: 'Nikkei 225',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (JPY) · Flux actions TSE non configuré',
  },
  {
    code: 'XHKG',
    mic: 'XHKG',
    name: 'Hong Kong Stock Exchange (HKEX)',
    country: 'Hong Kong',
    city: 'Hong Kong',
    region: 'ASIA_PACIFIC',
    currency: 'HKD',
    timezone: 'Asia/Hong_Kong',
    openMinutesLocal: 9 * 60 + 30,
    closeMinutesLocal: 16 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:30 – 16:00 HKT',
    benchmarkSymbol: 'HSI',
    benchmarkName: 'Hang Seng Index',
    primaryProviderId: 'none',
    primaryProviderName: 'Flux HKEX payant requis',
  },
  {
    code: 'XSHG',
    mic: 'XSHG',
    name: 'Shanghai Stock Exchange (SSE)',
    country: 'Chine',
    city: 'Shanghai',
    region: 'ASIA_PACIFIC',
    currency: 'CNY',
    timezone: 'Asia/Shanghai',
    openMinutesLocal: 9 * 60 + 30,
    closeMinutesLocal: 15 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:30 – 15:00 CST',
    benchmarkSymbol: 'USDCNY',
    benchmarkName: 'SSE Composite / Taux USD/CNY BCE',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (CNY)',
  },
  {
    code: 'XSHE',
    mic: 'XSHE',
    name: 'Shenzhen Stock Exchange (SZSE)',
    country: 'Chine',
    city: 'Shenzhen',
    region: 'ASIA_PACIFIC',
    currency: 'CNY',
    timezone: 'Asia/Shanghai',
    openMinutesLocal: 9 * 60 + 30,
    closeMinutesLocal: 15 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:30 – 15:00 CST',
    benchmarkSymbol: 'SZCOMP',
    benchmarkName: 'SZSE Component',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (CNY)',
  },
  {
    code: 'XKRX',
    mic: 'XKRX',
    name: 'Korea Exchange (KRX)',
    country: 'Corée du Sud',
    city: 'Séoul',
    region: 'ASIA_PACIFIC',
    currency: 'KRW',
    timezone: 'Asia/Seoul',
    openMinutesLocal: 9 * 60,
    closeMinutesLocal: 15 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:00 – 15:30 KST',
    benchmarkSymbol: 'USDKRW',
    benchmarkName: 'KOSPI / Taux USD/KRW BCE',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (KRW)',
  },
  {
    code: 'XNSE',
    mic: 'XNSE',
    name: 'National Stock Exchange of India (NSE)',
    country: 'Inde',
    city: 'Mumbai',
    region: 'ASIA_PACIFIC',
    currency: 'INR',
    timezone: 'Asia/Kolkata',
    openMinutesLocal: 9 * 60 + 15,
    closeMinutesLocal: 15 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:15 – 15:30 IST',
    benchmarkSymbol: 'USDINR',
    benchmarkName: 'NIFTY 50 / Taux USD/INR BCE',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (INR)',
  },
  {
    code: 'XASX',
    mic: 'XASX',
    name: 'Australian Securities Exchange (ASX)',
    country: 'Australie',
    city: 'Sydney',
    region: 'ASIA_PACIFIC',
    currency: 'AUD',
    timezone: 'Australia/Sydney',
    openMinutesLocal: 10 * 60,
    closeMinutesLocal: 16 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '10:00 – 16:00 AEST/AEDT',
    benchmarkSymbol: 'AUDUSD',
    benchmarkName: 'S&P/ASX 200 / Taux AUD/USD BCE',
    primaryProviderId: 'frankfurter_ecb',
    primaryProviderName: 'Frankfurter BCE (AUD)',
  },

  // Afrique (7)
  {
    code: 'BRVM',
    mic: 'XBRV',
    name: 'Bourse Régionale des Valeurs Mobilières (BRVM)',
    country: 'Zone UEMOA (8 pays)',
    city: 'Abidjan',
    region: 'AFRICA',
    currency: 'XOF',
    timezone: 'Africa/Abidjan',
    openMinutesLocal: 9 * 60 + 45,
    closeMinutesLocal: 15 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:45 – 15:30 GMT',
    benchmarkSymbol: 'BRVM-C',
    benchmarkName: 'BRVM Composite',
    primaryProviderId: 'brvm',
    primaryProviderName: 'Démo statique + Parité BCE USD/XOF',
  },
  {
    code: 'NGX',
    mic: 'XNSA',
    name: 'Nigerian Exchange (NGX)',
    country: 'Nigeria',
    city: 'Lagos',
    region: 'AFRICA',
    currency: 'NGN',
    timezone: 'Africa/Lagos',
    openMinutesLocal: 10 * 60,
    closeMinutesLocal: 14 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '10:00 – 14:30 WAT',
    benchmarkSymbol: 'NGX-ASI',
    benchmarkName: 'NGX All-Share Index',
    primaryProviderId: 'ngx',
    primaryProviderName: 'Démo statique (licence NGX requise)',
  },
  {
    code: 'JSE',
    mic: 'XJSE',
    name: 'Johannesburg Stock Exchange (JSE)',
    country: 'Afrique du Sud',
    city: 'Johannesburg',
    region: 'AFRICA',
    currency: 'ZAR',
    timezone: 'Africa/Johannesburg',
    openMinutesLocal: 9 * 60,
    closeMinutesLocal: 17 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:00 – 17:00 SAST',
    benchmarkSymbol: 'JSE-TOP40',
    benchmarkName: 'FTSE/JSE Top 40 & Taux USD/ZAR BCE',
    primaryProviderId: 'jse',
    primaryProviderName: 'Frankfurter BCE (ZAR) + Démo JSE',
  },
  {
    code: 'EGX',
    mic: 'XCAI',
    name: 'Egyptian Exchange (EGX)',
    country: 'Égypte',
    city: 'Le Caire',
    region: 'AFRICA',
    currency: 'EGP',
    timezone: 'Africa/Cairo',
    openMinutesLocal: 10 * 60,
    closeMinutesLocal: 14 * 60 + 30,
    tradingDays: [0, 1, 2, 3, 4], // Dimanche à Jeudi
    tradingHoursLocal: '10:00 – 14:30 EET (Dim–Jeu)',
    benchmarkSymbol: 'EGX30',
    benchmarkName: 'EGX 30 Index',
    primaryProviderId: 'none',
    primaryProviderName: 'Non configuré (licence EGX requise)',
  },
  {
    code: 'NSE_KE',
    mic: 'XNAI',
    name: 'Nairobi Securities Exchange (NSE)',
    country: 'Kenya',
    city: 'Nairobi',
    region: 'AFRICA',
    currency: 'KES',
    timezone: 'Africa/Nairobi',
    openMinutesLocal: 9 * 60,
    closeMinutesLocal: 15 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:00 – 15:00 EAT',
    benchmarkSymbol: 'NSE20',
    benchmarkName: 'NSE 20 Share Index',
    primaryProviderId: 'none',
    primaryProviderName: 'Non configuré (licence NSE Kenya requise)',
  },
  {
    code: 'GSE',
    mic: 'XGHA',
    name: 'Ghana Stock Exchange (GSE)',
    country: 'Ghana',
    city: 'Accra',
    region: 'AFRICA',
    currency: 'GHS',
    timezone: 'Africa/Accra',
    openMinutesLocal: 10 * 60,
    closeMinutesLocal: 15 * 60,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '10:00 – 15:00 GMT',
    benchmarkSymbol: 'GSE-CI',
    benchmarkName: 'GSE Composite Index',
    primaryProviderId: 'none',
    primaryProviderName: 'Non configuré (licence GSE requise)',
  },
  {
    code: 'CSE',
    mic: 'XCAS',
    name: 'Casablanca Stock Exchange',
    country: 'Maroc',
    city: 'Casablanca',
    region: 'AFRICA',
    currency: 'MAD',
    timezone: 'Africa/Casablanca',
    openMinutesLocal: 9 * 60 + 30,
    closeMinutesLocal: 15 * 60 + 30,
    tradingDays: [1, 2, 3, 4, 5],
    tradingHoursLocal: '09:30 – 15:30 WET/WEST',
    benchmarkSymbol: 'MASI',
    benchmarkName: 'MASI All Shares',
    primaryProviderId: 'none',
    primaryProviderName: 'Non configuré (licence Bourse de Casablanca requise)',
  },
];

function computeLocalSessionState(meta: StaticExchangeMeta, now = new Date()): {
  isOpenNow: boolean;
  sessionStateLabel: string;
  localTimeLabel: string;
} {
  try {
    const weekdayFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: meta.timezone,
      weekday: 'short',
    }).format(now);
    const weekdayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const dayIndex = weekdayMap[weekdayFmt] ?? 1;

    const timeFmt = new Intl.DateTimeFormat('fr-FR', {
      timeZone: meta.timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = timeFmt.formatToParts(now);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    const mins = hour * 60 + minute;
    const localTimeLabel = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

    const isTradingDay = meta.tradingDays.includes(dayIndex);
    const isOpenNow =
      isTradingDay && mins >= meta.openMinutesLocal && mins <= meta.closeMinutesLocal;

    return {
      isOpenNow,
      sessionStateLabel: isOpenNow ? 'Séance ouverte' : isTradingDay ? 'Hors séance' : 'Fermée (week-end)',
      localTimeLabel,
    };
  } catch {
    return {
      isOpenNow: false,
      sessionStateLabel: 'Hors séance',
      localTimeLabel: 'N/D',
    };
  }
}

export function getProviderAuditCatalog(): ProviderAuditEntry[] {
  const quota = defaultMarketQuotaGuard.getSnapshot();
  const qMap = new Map(quota.providers.map((p) => [p.providerId, p]));

  const avKey = Boolean(process.env.MARKET_DATA_API_KEY?.trim());
  const gnewsKey = Boolean(process.env.NEWS_API_KEY?.trim());
  const tdKey = defaultMarketQuotaGuard.getProviderInfo('twelve_data').displayAllowed;

  return [
    {
      providerId: 'frankfurter_ecb',
      displayName: 'Frankfurter / Banque Centrale Européenne',
      scope: 'Taux de change mondiaux & africains (EUR, USD, XOF, ZAR, JPY, GBP, CHF, CAD, AUD, CNY, INR, KRW)',
      tier: 'FREE_ZERO_KEY',
      dataStatus: 'DELAYED',
      configured: true,
      displayAllowed: true,
      officialLimit: 'Open Data MIT (sans clé API)',
      safetyLimit: 'Cache TTL 15 min + garde 30 req/min',
      legalNote: 'Licence MIT ouverte : affichage et analyse autorisés à 0 FCFA.',
      reason: 'Actif en continu sans aucune clé API.',
    },
    {
      providerId: 'alpha_vantage',
      displayName: 'Alpha Vantage',
      scope: 'Actions / ETF US (NYSE, NASDAQ : SPY, QQQ, DIA)',
      tier: 'FREE_QUOTA',
      dataStatus: avKey ? 'HISTORICAL' : 'NOT_CONFIGURED',
      configured: avKey,
      displayAllowed: true,
      officialLimit: '25 req/jour · 5 req/min (TIME_SERIES_DAILY)',
      safetyLimit: `${qMap.get('alpha_vantage')?.remainingDaily ?? 20}/20 jour`,
      legalNote: 'Clôture journalière EOD uniquement (jamais temps réel).',
      reason: avKey
        ? 'Clé MARKET_DATA_API_KEY configurée.'
        : 'MARKET_DATA_API_KEY absente : aucun appel sortant.',
    },
    {
      providerId: 'finnhub',
      displayName: 'Finnhub',
      scope: 'Actions US (NYSE / NASDAQ)',
      tier: 'COMMERCIAL_GATED',
      dataStatus: defaultFinnhubAdapter.isConfigured()
        ? defaultFinnhubAdapter.isPublicDisplayAllowed()
          ? 'DELAYED'
          : 'NOT_CONFIGURED'
        : 'NOT_CONFIGURED',
      configured: defaultFinnhubAdapter.isConfigured(),
      displayAllowed: defaultFinnhubAdapter.isPublicDisplayAllowed(),
      officialLimit: '60 req/min gratuit',
      safetyLimit: '45 req/min (opt-in licence requis)',
      legalNote:
        'Plan gratuit limité à un usage personnel sans FINNHUB_COMMERCIAL_LICENSE=true.',
      reason: defaultFinnhubAdapter.isConfigured()
        ? defaultFinnhubAdapter.isPublicDisplayAllowed()
          ? 'Actif avec licence opt-in.'
          : 'Clé détectée mais affichage public bloqué sans licence.'
        : 'FINNHUB_API_KEY non configurée.',
    },
    {
      providerId: 'fmp',
      displayName: 'Financial Modeling Prep (FMP)',
      scope: 'Actions US & fondamentaux EOD',
      tier: 'COMMERCIAL_GATED',
      dataStatus: defaultFmpAdapter.isConfigured()
        ? defaultFmpAdapter.isPublicDisplayAllowed()
          ? 'HISTORICAL'
          : 'NOT_CONFIGURED'
        : 'NOT_CONFIGURED',
      configured: defaultFmpAdapter.isConfigured(),
      displayAllowed: defaultFmpAdapter.isPublicDisplayAllowed(),
      officialLimit: '250 req/jour gratuit (EOD)',
      safetyLimit: '200 req/jour (opt-in licence requis)',
      legalNote: 'Redistribution publique bloquée sans FMP_COMMERCIAL_LICENSE=true.',
      reason: defaultFmpAdapter.isConfigured()
        ? defaultFmpAdapter.isPublicDisplayAllowed()
          ? 'Actif avec licence opt-in.'
          : 'Clé détectée mais affichage public bloqué sans licence.'
        : 'FMP_API_KEY non configurée.',
    },
    {
      providerId: 'twelve_data',
      displayName: 'Twelve Data (Plan Basic)',
      scope: 'Marchés mondiaux',
      tier: 'COMMERCIAL_GATED',
      dataStatus: tdKey ? 'DELAYED' : 'NOT_CONFIGURED',
      configured: Boolean(process.env.TWELVE_DATA_API_KEY?.trim()),
      displayAllowed: tdKey,
      officialLimit: '800 crédits/jour · 8/min',
      safetyLimit: 'Bloqué en affichage public',
      legalNote: 'Conditions Twelve Data Basic : non-display strict sans licence commerciale.',
      reason: 'Affichage public bloqué par conformité contractuelle.',
    },
    {
      providerId: 'gnews',
      displayName: 'GNews',
      scope: 'Actualités économiques mondiales et africaines',
      tier: 'FREE_QUOTA',
      dataStatus: gnewsKey ? 'DELAYED' : 'NOT_CONFIGURED',
      configured: gnewsKey,
      displayAllowed: true,
      officialLimit: '100 req/jour (délai minimum 12h)',
      safetyLimit: `${qMap.get('gnews')?.remainingDaily ?? 90}/90 jour`,
      legalNote: 'Offre gratuite différée de 12h (non instantané, usage non commercial).',
      reason: gnewsKey
        ? 'Clé NEWS_API_KEY configurée (complète les 10 flux RSS publics).'
        : 'NEWS_API_KEY absente : 10 flux RSS publics gratuits actifs par défaut.',
    },
    {
      providerId: 'open_er_api',
      displayName: 'Open ExchangeRate-API (Devises africaines)',
      scope: 'Taux indicatifs USD/NGN, EUR/NGN, USD/KES, USD/GHS, USD/EGP, USD/MAD, EUR/XOF',
      tier: 'FREE_ZERO_KEY',
      dataStatus: 'DELAYED',
      configured: true,
      displayAllowed: true,
      officialLimit: 'Accès ouvert quotidien sans clé API (attribution requise)',
      safetyLimit: 'Cache serveur 6 h (0 FCFA)',
      legalNote: 'Attribution requise : « Rates By Exchange Rate API » (données journalières différées).',
      reason: 'Actif sans clé API pour couvrir les devises africaines hors BCE.',
    },
    {
      providerId: 'sec_edgar',
      displayName: 'SEC EDGAR XBRL (Company Facts)',
      scope: 'États financiers publics US (24 grandes capitalisations : AAPL, MSFT, NVDA, etc.)',
      tier: 'FREE_ZERO_KEY',
      dataStatus: 'HISTORICAL',
      configured: true,
      displayAllowed: true,
      officialLimit: 'API publique SEC (User-Agent identifié, ≤ 10 req/s)',
      safetyLimit: 'Cache serveur 24 h par émetteur (0 FCFA)',
      legalNote: 'Données publiques fédérales américaines (dépôts 10-K / 10-Q officiels).',
      reason: 'Actif sans clé API pour alimenter les fondamentaux réels sur les fiches actions US.',
    },
    {
      providerId: 'fred_ecb_macro',
      displayName: 'FRED St. Louis & BCE (Taux directeurs / macro)',
      scope: 'Fed Funds, US Treasury 10Y (DGS10), taux directeur BCE (MRR_FR)',
      tier: 'FREE_ZERO_KEY',
      dataStatus: 'HISTORICAL',
      configured: true,
      displayAllowed: true,
      officialLimit: 'Téléchargements CSV ouverts sans clé API',
      safetyLimit: 'Cache serveur 6 h (0 FCFA)',
      legalNote: 'Séries publiques officielles Banque centrale européenne et Réserve fédérale de St. Louis.',
      reason: 'Actif sans clé API pour le contexte macroéconomique réel.',
    },
    {
      providerId: 'public_rss_news',
      displayName: 'Agrégateur RSS/RDF financiers publics (10 flux)',
      scope: 'Actualités mondiales, européennes et africaines vérifiées (HTTP 200)',
      tier: 'FREE_ZERO_KEY',
      dataStatus: 'DELAYED',
      configured: true,
      displayAllowed: true,
      officialLimit: 'Flux syndiqués publics sans clé API',
      safetyLimit: 'Cache serveur 10 min + déduplication + timeout 6 s/flux',
      legalNote: 'Titres, extraits courts et liens vers les éditeurs originaux (aucun scraping de contenu complet).',
      reason: 'Actif par défaut dans Découvrir et pour la surveillance de marché (0 FCFA).',
    },
    {
      providerId: 'stooq',
      displayName: 'Stooq CSV',
      scope: 'Indices mondiaux',
      tier: 'EXCLUDED',
      dataStatus: 'EXCLUDED',
      configured: false,
      displayAllowed: false,
      officialLimit: 'Aucun SLA API public',
      safetyLimit: 'EXCLU',
      legalNote: 'Exclu : protection anti-bot / HTTP 403 et absence de licence d’API ouverte.',
      reason: 'Exclu volontairement du pipeline GREENS (non fiable et non conforme).',
    },
    {
      providerId: 'african_exchanges_official',
      displayName: 'Flux officiels Afrique (BRVM · NGX · JSE · EGX · NSE · GSE · CSE)',
      scope: 'Bourses africaines',
      tier: 'COMMERCIAL_GATED',
      dataStatus: 'NOT_CONFIGURED',
      configured: false,
      displayAllowed: false,
      officialLimit: 'Licences payantes / flux propriétaires',
      safetyLimit: '0 FCFA — Aucun flux actions live connecté',
      legalNote:
        'Aucune API publique gratuite officielle n’existe pour BRVM, NGX, EGX, NSE Kenya, GSE ou Casablanca sans licence.',
      reason: 'Cotations actions marquées NOT_CONFIGURED en mode réel ; import CSV OHLCV et mode Démo séparé disponibles.',
    },
  ];
}

function mapRegionToGlobalRegion(asset: MarketAsset): GlobalGeographicRegion {
  if (asset.geographicRegion) return asset.geographicRegion;
  if (asset.region === 'BRVM' || asset.region === 'NGX' || asset.region === 'JSE') {
    return 'AFRICA';
  }
  const ex = asset.exchange.toUpperCase();
  if (ex.includes('NYSE') || ex.includes('NASDAQ') || ex.includes('TORONTO')) {
    return 'NORTH_AMERICA';
  }
  if (
    ex.includes('TOKYO') ||
    ex.includes('TSE') ||
    ex.includes('HONG') ||
    ex.includes('SHANGHAI') ||
    ex.includes('ASX')
  ) {
    return 'ASIA_PACIFIC';
  }
  return 'EUROPE';
}

function mapAssetExchangeCode(asset: MarketAsset): string {
  if (asset.exchangeCode) return asset.exchangeCode;
  const ex = asset.exchange.toUpperCase();
  if (ex.includes('NASDAQ')) return 'NASDAQ';
  if (ex.includes('NYSE') || ex.includes('CBOE')) return 'NYSE';
  if (ex.includes('PARIS') || ex.includes('EURONEXT')) return 'XPAR';
  if (ex.includes('LSE')) return 'XLON';
  if (ex.includes('TSE') || ex.includes('TOKYO')) return 'XTKS';
  if (asset.region === 'BRVM') return 'BRVM';
  if (asset.region === 'NGX') return 'NGX';
  if (asset.region === 'JSE') return 'JSE';
  return 'ECB_FX';
}

export async function buildGlobalMarketsDirectory(
  marketMode: 'demo' | 'live',
  cacheTtlSeconds = 120,
  options?: {
    fxAssetsOverride?: MarketAsset[];
    openFxAssetsOverride?: MarketAsset[];
    fredAssetsOverride?: MarketAsset[];
    datasetStore?: ImportedDatasetStore;
  }
): Promise<GlobalMarketsDirectoryPayload> {
  const datasetStore = options?.datasetStore ?? defaultImportedDatasetStore;
  const importedAssets = datasetStore.listAssets();
  const generatedAt = new Date().toISOString();
  const demoAssets =
    marketMode === 'demo' ? await new DemoMarketProvider().getAllAssets() : [];

  const [fxRes, openFxRes] = await Promise.all([
    options?.fxAssetsOverride !== undefined
      ? Promise.resolve({ assets: options.fxAssetsOverride, status: 'DELAYED' as const })
      : defaultFrankfurterAdapter
          .fetchFxAssets(Math.max(300, cacheTtlSeconds))
          .catch(() => ({ assets: [] as MarketAsset[], status: 'UNAVAILABLE' as const })),
    options?.openFxAssetsOverride !== undefined
      ? Promise.resolve({
          assets: options.openFxAssetsOverride,
          status: 'DELAYED' as const,
          fetchedAt: generatedAt,
        })
      : options?.fxAssetsOverride !== undefined
        ? Promise.resolve({ assets: [] as MarketAsset[], status: 'DELAYED' as const, fetchedAt: generatedAt })
        : defaultOpenExchangeRatesAdapter
            .fetchAfricanFxAssets()
            .catch(() => ({ assets: [] as MarketAsset[], status: 'UNAVAILABLE' as const, fetchedAt: generatedAt })),
  ]);

  // Fusion FX : Frankfurter/BCE prioritaire (historique complet ~226 jours), complété par Open ExchangeRate-API (Afrique)
  const fxSeen = new Set<string>();
  const liveFxAssets: MarketAsset[] = [];
  for (const fx of [...fxRes.assets, ...openFxRes.assets]) {
    const key = fx.symbol.toUpperCase();
    if (!fxSeen.has(key)) {
      fxSeen.add(key);
      liveFxAssets.push(fx);
    }
  }

  // Clôtures journalières FRED (sans clé) : indices US/Japon et matières premières énergétiques
  let fredAssets: MarketAsset[] = [];
  if (marketMode === 'live') {
    fredAssets =
      options?.fredAssetsOverride ??
      (options?.fxAssetsOverride !== undefined
        ? []
        : await defaultFredAdapter
            .fetchAssets()
            .then((r) => r.assets)
            .catch(() => [] as MarketAsset[]));
  }

  let alphaAssets: MarketAsset[] = [];
  if (marketMode === 'live' && getLiveMarketProvider().getStatus().configured) {
    alphaAssets = await getLiveMarketProvider()
      .getAllAssets(cacheTtlSeconds)
      .catch(() => [] as MarketAsset[]);
  }

  const avStatus: MarketDataStatus =
    alphaAssets.length > 0
      ? alphaAssets[0]?.freshnessStatus === 'CACHED'
        ? 'CACHED'
        : 'HISTORICAL'
      : process.env.MARKET_DATA_API_KEY?.trim()
        ? 'ERROR'
        : 'NOT_CONFIGURED';

  const fxStatus: MarketDataStatus =
    liveFxAssets.length > 0
      ? fxRes.status === 'CACHED' && openFxRes.status !== 'DELAYED'
        ? 'CACHED'
        : 'DELAYED'
      : 'UNAVAILABLE';

  const exchanges: ExchangeDirectoryEntry[] = EXCHANGE_CATALOG.map((meta) => {
    const localState = computeLocalSessionState(meta);
    let dataStatus: MarketDataStatus = 'NOT_CONFIGURED';
    let statusDetail = 'Flux actions non configuré en 0 FCFA (import CSV OHLCV disponible).';
    const importedForEx = importedAssets.filter(
      (a) => mapAssetExchangeCode(a) === meta.code
    );
    const hasCurrencyFx = liveFxAssets.some(
      (fx) => fx.symbol.toUpperCase().includes(meta.currency.toUpperCase())
    );
    const fxNote = hasCurrencyFx
      ? ` Paire FX ${meta.currency} réelle disponible (Frankfurter BCE / Open ER-API).`
      : '';

    const fredForEx = fredAssets.filter((a) => a.exchangeCode === meta.code);
    if (fredForEx.length > 0 && alphaAssets.length === 0) {
      dataStatus = fredForEx.some((a) => a.isStale) ? 'CACHED' : 'HISTORICAL';
      statusDetail = `Indice de référence en clôture journalière via FRED (${fredForEx
        .map((a) => a.symbol)
        .join(', ')}) — pas de cotation temps réel ni d’actions individuelles sans clé/CSV.${
        importedForEx.length > 0 ? ` ${importedForEx.length} série(s) CSV importée(s).` : ''
      }${fxNote}`;
    } else if (meta.code === 'NYSE' || meta.code === 'NASDAQ') {
      dataStatus =
        alphaAssets.length > 0
          ? avStatus
          : importedForEx.length > 0
            ? 'IMPORTED'
            : marketMode === 'demo'
              ? 'DEMO'
              : avStatus;
      statusDetail =
        alphaAssets.length > 0
          ? 'Clôture journalière Alpha Vantage TIME_SERIES_DAILY active sur SPY, QQQ, DIA + fondamentaux SEC EDGAR.'
          : importedForEx.length > 0
            ? `${importedForEx.length} série(s) OHLCV importée(s) via CSV TradingView + fondamentaux SEC EDGAR.`
            : marketMode === 'demo'
              ? 'Jeu de démonstration statique actif (indices SPX/NDX).'
              : 'MARKET_DATA_API_KEY absente pour les cotations US (import CSV OHLCV et fondamentaux SEC EDGAR disponibles à 0 FCFA).';
    } else if (importedForEx.length > 0) {
      dataStatus = 'IMPORTED';
      statusDetail = `${importedForEx.length} série(s) OHLCV importée(s) pour ${meta.code} via CSV.${fxNote}`;
    } else if (marketMode === 'demo' && demoAssets.some((d) => mapAssetExchangeCode(d) === meta.code)) {
      dataStatus = 'DEMO';
      statusDetail = `Jeu de démonstration statique actif (clairement isolé du mode réel).${fxNote}`;
    } else {
      dataStatus = 'NOT_CONFIGURED';
      statusDetail = `Cotations actions ${meta.code} non connectées en flux gratuit redistribuable (import CSV OHLCV disponible).${fxNote}`;
    }

    return {
      code: meta.code,
      mic: meta.mic,
      name: meta.name,
      country: meta.country,
      city: meta.city,
      region: meta.region,
      currency: meta.currency,
      timezone: meta.timezone,
      tradingHoursLocal: meta.tradingHoursLocal,
      isOpenNow: localState.isOpenNow,
      sessionStateLabel: localState.sessionStateLabel,
      localTimeLabel: localState.localTimeLabel,
      benchmarkSymbol: meta.benchmarkSymbol,
      benchmarkName: meta.benchmarkName,
      primaryProviderId: meta.primaryProviderId,
      primaryProviderName: meta.primaryProviderName,
      dataStatus,
      statusDetail,
      trackedCount: 0,
    };
  });

  const instruments: TrackedInstrumentEntry[] = [];
  const seenSymbols = new Set<string>();

  const pushAsset = (asset: MarketAsset, forcedStatus?: MarketDataStatus) => {
    const key = asset.symbol.toUpperCase();
    if (seenSymbols.has(key)) return;
    seenSymbols.add(key);

    const exCode = mapAssetExchangeCode(asset);
    const geo = mapRegionToGlobalRegion(asset);
    const status: MarketDataStatus =
      forcedStatus ??
      asset.dataStatus ??
      (asset.isDemo
        ? 'DEMO'
        : asset.freshnessStatus === 'CACHED'
          ? 'CACHED'
          : asset.freshnessStatus === 'DELAYED'
            ? 'DELAYED'
            : 'HISTORICAL');

    instruments.push({
      symbol: asset.symbol,
      name: asset.name,
      country: asset.country ?? (geo === 'NORTH_AMERICA' ? 'États-Unis' : geo === 'AFRICA' ? asset.region : 'International'),
      exchangeCode: exCode,
      exchangeName: asset.exchange,
      geographicRegion: geo,
      category: asset.category,
      currency: asset.currency,
      dataStatus: status,
      provider: asset.provider ?? asset.dataSourceLabel,
      price: asset.price,
      changePercent: asset.changePercent,
      sourceTimestamp: asset.sourceTimestamp ?? asset.lastUpdated,
      fetchedAt: asset.fetchedAt ?? generatedAt,
      asset: {
        ...asset,
        exchangeCode: exCode,
        geographicRegion: geo,
        dataStatus: status,
      },
    });
  };

  // importedAssets déjà chargé ci-dessus depuis datasetStore

  // 1. Priorité aux flux réels et séries importées OHLCV (CSV TradingView, Alpha Vantage, Frankfurter BCE)
  for (const imp of importedAssets) {
    pushAsset(imp, 'IMPORTED');
  }
  for (const a of alphaAssets) {
    pushAsset(a);
  }
  for (const a of fredAssets) {
    pushAsset(a, a.isStale ? 'CACHED' : 'HISTORICAL');
  }
  for (const fx of liveFxAssets) {
    pushAsset(fx, fx.freshnessStatus === 'CACHED' ? 'CACHED' : fxStatus === 'UNAVAILABLE' ? 'DELAYED' : fxStatus);
  }

  // 2. Actifs de démonstration UNIQUEMENT lorsque marketMode === 'demo' (zéro mélange DEMO en mode réel)
  if (marketMode === 'demo') {
    for (const d of demoAssets) {
      if (seenSymbols.has(d.symbol.toUpperCase())) continue;
      pushAsset(d, 'DEMO');
    }
  }

  // 3. Places mondiales & africaines sans flux gratuit connecté (clairement marquées NOT_CONFIGURED, prix null)
  const unconfiguredWatchlist: Array<{
    symbol: string;
    name: string;
    country: string;
    exchangeCode: string;
    exchangeName: string;
    geographicRegion: GlobalGeographicRegion;
    currency: string;
    category?: 'ACTION' | 'ETF' | 'INDICE';
    reason: string;
  }> = [
    // Grandes capitalisations US (fondamentaux réels SEC EDGAR disponibles sur la fiche actif, prix via Alpha Vantage ou CSV)
    { symbol: 'AAPL', name: 'Apple Inc.', country: 'États-Unis', exchangeCode: 'NASDAQ', exchangeName: 'NASDAQ Stock Market', geographicRegion: 'NORTH_AMERICA', currency: 'USD', reason: 'Cotation non connectée sans clé/CSV. Fondamentaux réels SEC EDGAR disponibles sur la fiche actif.' },
    { symbol: 'MSFT', name: 'Microsoft Corporation', country: 'États-Unis', exchangeCode: 'NASDAQ', exchangeName: 'NASDAQ Stock Market', geographicRegion: 'NORTH_AMERICA', currency: 'USD', reason: 'Cotation non connectée sans clé/CSV. Fondamentaux réels SEC EDGAR disponibles sur la fiche actif.' },
    { symbol: 'NVDA', name: 'NVIDIA Corporation', country: 'États-Unis', exchangeCode: 'NASDAQ', exchangeName: 'NASDAQ Stock Market', geographicRegion: 'NORTH_AMERICA', currency: 'USD', reason: 'Cotation non connectée sans clé/CSV. Fondamentaux réels SEC EDGAR disponibles sur la fiche actif.' },
    { symbol: 'AMZN', name: 'Amazon.com Inc.', country: 'États-Unis', exchangeCode: 'NASDAQ', exchangeName: 'NASDAQ Stock Market', geographicRegion: 'NORTH_AMERICA', currency: 'USD', reason: 'Cotation non connectée sans clé/CSV. Fondamentaux réels SEC EDGAR disponibles sur la fiche actif.' },
    { symbol: 'GOOGL', name: 'Alphabet Inc.', country: 'États-Unis', exchangeCode: 'NASDAQ', exchangeName: 'NASDAQ Stock Market', geographicRegion: 'NORTH_AMERICA', currency: 'USD', reason: 'Cotation non connectée sans clé/CSV. Fondamentaux réels SEC EDGAR disponibles sur la fiche actif.' },
    { symbol: 'META', name: 'Meta Platforms Inc.', country: 'États-Unis', exchangeCode: 'NASDAQ', exchangeName: 'NASDAQ Stock Market', geographicRegion: 'NORTH_AMERICA', currency: 'USD', reason: 'Cotation non connectée sans clé/CSV. Fondamentaux réels SEC EDGAR disponibles sur la fiche actif.' },
    { symbol: 'TSLA', name: 'Tesla Inc.', country: 'États-Unis', exchangeCode: 'NASDAQ', exchangeName: 'NASDAQ Stock Market', geographicRegion: 'NORTH_AMERICA', currency: 'USD', reason: 'Cotation non connectée sans clé/CSV. Fondamentaux réels SEC EDGAR disponibles sur la fiche actif.' },
    { symbol: 'JPM', name: 'JPMorgan Chase & Co.', country: 'États-Unis', exchangeCode: 'NYSE', exchangeName: 'New York Stock Exchange', geographicRegion: 'NORTH_AMERICA', currency: 'USD', reason: 'Cotation non connectée sans clé/CSV. Fondamentaux réels SEC EDGAR disponibles sur la fiche actif.' },
    { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', country: 'États-Unis', exchangeCode: 'NYSE', exchangeName: 'New York Stock Exchange', geographicRegion: 'NORTH_AMERICA', currency: 'USD', category: 'ETF', reason: 'Configurez MARKET_DATA_API_KEY (Alpha Vantage EOD gratuit) ou importez un CSV TradingView.' },
    { symbol: 'QQQ', name: 'Invesco QQQ Trust (NASDAQ-100)', country: 'États-Unis', exchangeCode: 'NASDAQ', exchangeName: 'NASDAQ Stock Market', geographicRegion: 'NORTH_AMERICA', currency: 'USD', category: 'ETF', reason: 'Configurez MARKET_DATA_API_KEY (Alpha Vantage EOD gratuit) ou importez un CSV TradingView.' },
    // Références majeures Afrique (BRVM / NGX / JSE) — jamais de prix fictif en mode réel
    { symbol: 'SNTS.BRVM', name: 'Sonatel Sénégal', country: 'Sénégal (UEMOA)', exchangeCode: 'BRVM', exchangeName: 'BRVM Abidjan', geographicRegion: 'AFRICA', currency: 'XOF', reason: 'Aucune API publique gratuite BRVM : importez un CSV OHLCV TradingView ou activez le mode Démo.' },
    { symbol: 'ETIT.BRVM', name: 'Ecobank Transnational (ETI)', country: 'Togo (UEMOA)', exchangeCode: 'BRVM', exchangeName: 'BRVM Abidjan', geographicRegion: 'AFRICA', currency: 'XOF', reason: 'Aucune API publique gratuite BRVM : importez un CSV OHLCV TradingView.' },
    { symbol: 'ONTBF.BRVM', name: 'Onatel Burkina Faso', country: 'Burkina Faso (UEMOA)', exchangeCode: 'BRVM', exchangeName: 'BRVM Abidjan', geographicRegion: 'AFRICA', currency: 'XOF', reason: 'Aucune API publique gratuite BRVM : importez un CSV OHLCV TradingView.' },
    { symbol: 'DANGCEM.NGX', name: 'Dangote Cement PLC', country: 'Nigeria', exchangeCode: 'NGX', exchangeName: 'Nigerian Exchange', geographicRegion: 'AFRICA', currency: 'NGN', reason: 'Aucune API publique gratuite NGX : importez un CSV OHLCV TradingView.' },
    { symbol: 'MTNN.NGX', name: 'MTN Nigeria Communications', country: 'Nigeria', exchangeCode: 'NGX', exchangeName: 'Nigerian Exchange', geographicRegion: 'AFRICA', currency: 'NGN', reason: 'Aucune API publique gratuite NGX : importez un CSV OHLCV TradingView.' },
    { symbol: 'NPN.JSE', name: 'Naspers Limited', country: 'Afrique du Sud', exchangeCode: 'JSE', exchangeName: 'Johannesburg Stock Exchange', geographicRegion: 'AFRICA', currency: 'ZAR', reason: 'Aucune API publique gratuite JSE : importez un CSV OHLCV TradingView.' },
    {
      symbol: 'SHOP.TO',
      name: 'Shopify Inc. (TSX)',
      country: 'Canada',
      exchangeCode: 'TSX',
      exchangeName: 'Toronto Stock Exchange',
      geographicRegion: 'NORTH_AMERICA',
      currency: 'CAD',
      reason: 'Flux actions TSX non connecté en 0 FCFA (paire USD/CAD disponible via BCE).',
    },
    {
      symbol: 'ASML.AS',
      name: 'ASML Holding N.V.',
      country: 'Pays-Bas',
      exchangeCode: 'XAMS',
      exchangeName: 'Euronext Amsterdam',
      geographicRegion: 'EUROPE',
      currency: 'EUR',
      reason: 'Flux actions Euronext Amsterdam non connecté sans licence payante.',
    },
    {
      symbol: 'SAP.DE',
      name: 'SAP SE',
      country: 'Allemagne',
      exchangeCode: 'XETR',
      exchangeName: 'Deutsche Börse / Xetra',
      geographicRegion: 'EUROPE',
      currency: 'EUR',
      reason: 'Flux actions Xetra non connecté sans licence payante.',
    },
    {
      symbol: 'NESN.SW',
      name: 'Nestlé S.A.',
      country: 'Suisse',
      exchangeCode: 'XSWX',
      exchangeName: 'SIX Swiss Exchange',
      geographicRegion: 'EUROPE',
      currency: 'CHF',
      reason: 'Flux actions SIX Swiss Exchange non connecté sans licence payante.',
    },
    {
      symbol: 'ENI.MI',
      name: 'Eni S.p.A.',
      country: 'Italie',
      exchangeCode: 'XMIL',
      exchangeName: 'Borsa Italiana',
      geographicRegion: 'EUROPE',
      currency: 'EUR',
      reason: 'Flux actions Borsa Italiana non connecté sans licence payante.',
    },
    {
      symbol: '0700.HK',
      name: 'Tencent Holdings Ltd.',
      country: 'Hong Kong',
      exchangeCode: 'XHKG',
      exchangeName: 'Hong Kong Stock Exchange',
      geographicRegion: 'ASIA_PACIFIC',
      currency: 'HKD',
      reason: 'Flux HKEX non connecté en offre gratuite.',
    },
    {
      symbol: '600519.SS',
      name: 'Kweichow Moutai Co.',
      country: 'Chine',
      exchangeCode: 'XSHG',
      exchangeName: 'Shanghai Stock Exchange',
      geographicRegion: 'ASIA_PACIFIC',
      currency: 'CNY',
      reason: 'Flux actions Shanghai Stock Exchange non connecté en offre gratuite.',
    },
    {
      symbol: '300750.SZ',
      name: 'CATL (Contemporary Amperex)',
      country: 'Chine',
      exchangeCode: 'XSHE',
      exchangeName: 'Shenzhen Stock Exchange',
      geographicRegion: 'ASIA_PACIFIC',
      currency: 'CNY',
      reason: 'Flux actions Shenzhen Stock Exchange non connecté en offre gratuite.',
    },
    {
      symbol: '005930.KS',
      name: 'Samsung Electronics Co.',
      country: 'Corée du Sud',
      exchangeCode: 'XKRX',
      exchangeName: 'Korea Exchange',
      geographicRegion: 'ASIA_PACIFIC',
      currency: 'KRW',
      reason: 'Flux actions KRX non connecté en offre gratuite.',
    },
    {
      symbol: 'RELIANCE.NS',
      name: 'Reliance Industries Ltd.',
      country: 'Inde',
      exchangeCode: 'XNSE',
      exchangeName: 'National Stock Exchange of India',
      geographicRegion: 'ASIA_PACIFIC',
      currency: 'INR',
      reason: 'Flux actions NSE India non connecté en offre gratuite.',
    },
    {
      symbol: 'BHP.AX',
      name: 'BHP Group Ltd.',
      country: 'Australie',
      exchangeCode: 'XASX',
      exchangeName: 'Australian Securities Exchange',
      geographicRegion: 'ASIA_PACIFIC',
      currency: 'AUD',
      reason: 'Flux actions ASX non connecté en offre gratuite.',
    },
    {
      symbol: 'EGX30',
      name: 'EGX 30 Benchmark',
      country: 'Égypte',
      exchangeCode: 'EGX',
      exchangeName: 'Egyptian Exchange',
      geographicRegion: 'AFRICA',
      currency: 'EGP',
      reason: 'Aucune API publique gratuite officielle pour EGX (licence requise).',
    },
    {
      symbol: 'SCOM.NR',
      name: 'Safaricom PLC',
      country: 'Kenya',
      exchangeCode: 'NSE_KE',
      exchangeName: 'Nairobi Securities Exchange',
      geographicRegion: 'AFRICA',
      currency: 'KES',
      reason: 'Aucune API publique gratuite officielle pour NSE Kenya (licence requise).',
    },
    {
      symbol: 'MTNGH.GH',
      name: 'Scancom PLC (MTN Ghana)',
      country: 'Ghana',
      exchangeCode: 'GSE',
      exchangeName: 'Ghana Stock Exchange',
      geographicRegion: 'AFRICA',
      currency: 'GHS',
      reason: 'Aucune API publique gratuite officielle pour GSE (licence requise).',
    },
    {
      symbol: 'IAM.CS',
      name: 'Maroc Telecom (IAM)',
      country: 'Maroc',
      exchangeCode: 'CSE',
      exchangeName: 'Casablanca Stock Exchange',
      geographicRegion: 'AFRICA',
      currency: 'MAD',
      reason: 'Aucune API publique gratuite officielle pour Casablanca Stock Exchange.',
    },
  ];

  for (const w of unconfiguredWatchlist) {
    if (seenSymbols.has(w.symbol.toUpperCase())) continue;
    instruments.push({
      symbol: w.symbol,
      name: w.name,
      country: w.country,
      exchangeCode: w.exchangeCode,
      exchangeName: w.exchangeName,
      geographicRegion: w.geographicRegion,
      category: w.category ?? 'ACTION',
      currency: w.currency,
      dataStatus: 'NOT_CONFIGURED',
      provider: 'Non configuré',
      price: null,
      changePercent: null,
      sourceTimestamp: null,
      fetchedAt: null,
      unavailableReason: w.reason,
    });
  }

  // Compter les instruments par bourse
  for (const ex of exchanges) {
    ex.trackedCount = instruments.filter((i) => i.exchangeCode === ex.code).length;
  }

  // Inclure explicitement les adaptateurs africains pour vérifier qu'ils restent non connectés
  void new BrvmMarketAdapter();
  void new NgxMarketAdapter();
  void new JseMarketAdapter();

  const providers = getProviderAuditCatalog();
  const isRealStatus = (s: MarketDataStatus) =>
    s === 'LIVE' || s === 'DELAYED' || s === 'HISTORICAL' || s === 'CACHED';
  const connectedExchangesCount = exchanges.filter(
    (e) => isRealStatus(e.dataStatus) || e.dataStatus === 'IMPORTED'
  ).length;
  const realInstrumentsCount = instruments.filter((i) => isRealStatus(i.dataStatus)).length;
  const importedInstrumentsCount = instruments.filter((i) => i.dataStatus === 'IMPORTED').length;
  const demoInstrumentsCount = instruments.filter((i) => i.dataStatus === 'DEMO').length;

  return {
    generatedAt,
    budgetFcfa: 0,
    exchanges,
    providers,
    instruments,
    liveFxAssets,
    quotas: defaultMarketQuotaGuard.getSnapshot(),
    summary: {
      totalExchanges: exchanges.length,
      connectedExchangesCount,
      northAmericaCount: exchanges.filter((e) => e.region === 'NORTH_AMERICA').length,
      europeCount: exchanges.filter((e) => e.region === 'EUROPE').length,
      asiaPacificCount: exchanges.filter((e) => e.region === 'ASIA_PACIFIC').length,
      africaCount: exchanges.filter((e) => e.region === 'AFRICA').length,
      liveProvidersCount: providers.filter((p) => p.configured && p.displayAllowed).length,
      liveFxCount: liveFxAssets.length,
      realInstrumentsCount,
      importedInstrumentsCount,
      demoInstrumentsCount,
      trackedInstrumentsCount: instruments.length,
    },
  };
}
