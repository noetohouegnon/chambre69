import type {
  FundamentalMetricValue,
  FundamentalMetricsSnapshot,
  MacroIndicatorEntry,
  MacroSnapshot,
  MarketAsset,
} from '../../../shared/types.ts';

// La SEC demande un User-Agent identifiant l'utilisateur (idéalement avec un e-mail de contact).
// Aucune adresse fictive : renseignez SEC_CONTACT_EMAIL pour respecter pleinement leur politique d'accès.
function secUserAgent(): string {
  const email = process.env.SEC_CONTACT_EMAIL?.trim();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? `GREENS personal research tool ${email}`
    : 'GREENS personal research tool (local)';
}
const FRED_FEDFUNDS_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=FEDFUNDS';
const FRED_DGS10_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10';
const ECB_MRR_URL =
  'https://data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.4F.KR.MRR_FR.LEV?lastNObservations=4&format=csvdata';

const MACRO_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SEC_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Table vérifiée des CIK SEC EDGAR pour les principales actions américaines suivies.
 * (Évite de télécharger ~1 Mo de company_tickers.json sur chaque requête.)
 */
export const US_EQUITY_CIK_MAP: Record<string, { cik: string; name: string; sector: string }> = {
  AAPL: { cik: '0000320193', name: 'Apple Inc.', sector: 'Technologie' },
  MSFT: { cik: '0000789019', name: 'Microsoft Corporation', sector: 'Technologie' },
  NVDA: { cik: '0001045810', name: 'NVIDIA Corporation', sector: 'Technologie' },
  AMZN: { cik: '0001018724', name: 'Amazon.com, Inc.', sector: 'Consommation' },
  GOOGL: { cik: '0001652044', name: 'Alphabet Inc.', sector: 'Télécommunications' },
  GOOG: { cik: '0001652044', name: 'Alphabet Inc.', sector: 'Télécommunications' },
  META: { cik: '0001326801', name: 'Meta Platforms, Inc.', sector: 'Télécommunications' },
  TSLA: { cik: '0001318605', name: 'Tesla, Inc.', sector: 'Industrie' },
  JPM: { cik: '0000019617', name: 'JPMorgan Chase & Co.', sector: 'Finance' },
  V: { cik: '0001403161', name: 'Visa Inc.', sector: 'Finance' },
  MA: { cik: '0001141391', name: 'Mastercard Incorporated', sector: 'Finance' },
  JNJ: { cik: '0000200406', name: 'Johnson & Johnson', sector: 'Santé' },
  XOM: { cik: '0000034088', name: 'Exxon Mobil Corporation', sector: 'Énergie' },
  WMT: { cik: '0000104169', name: 'Walmart Inc.', sector: 'Consommation' },
  PG: { cik: '0000080424', name: 'Procter & Gamble Co.', sector: 'Consommation' },
  BAC: { cik: '0000070858', name: 'Bank of America Corp.', sector: 'Finance' },
  KO: { cik: '0000021344', name: 'The Coca-Cola Company', sector: 'Consommation' },
  PEP: { cik: '0000077476', name: 'PepsiCo, Inc.', sector: 'Consommation' },
  NFLX: { cik: '0001065280', name: 'Netflix, Inc.', sector: 'Télécommunications' },
  AMD: { cik: '0000002488', name: 'Advanced Micro Devices, Inc.', sector: 'Technologie' },
  INTC: { cik: '0000050863', name: 'Intel Corporation', sector: 'Technologie' },
  CVX: { cik: '0000093410', name: 'Chevron Corporation', sector: 'Énergie' },
  UNH: { cik: '0000731766', name: 'UnitedHealth Group Inc.', sector: 'Santé' },
  PFE: { cik: '0000078003', name: 'Pfizer Inc.', sector: 'Santé' },
};

function emptyMetric(label: string, unit: string, source = 'Indisponible'): FundamentalMetricValue {
  return {
    label,
    value: null,
    unit,
    currency: null,
    period: null,
    filedAt: null,
    source,
    formatted: 'Données indisponibles',
  };
}

function formatMoney(value: number | null, currency = 'USD'): string {
  if (value === null || !Number.isFinite(value)) return 'Données indisponibles';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)} T ${currency}`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)} Md ${currency}`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)} M ${currency}`;
  return `${sign}${abs.toFixed(2)} ${currency}`;
}

function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Données indisponibles';
  return `${value >= 0 ? '+' : ''}${value.toFixed(2)} %`;
}

function makeEmptySnapshot(
  symbol: string,
  status: FundamentalMetricsSnapshot['status'],
  note: string,
  provider = 'SEC EDGAR (US XBRL)'
): FundamentalMetricsSnapshot {
  return {
    symbol,
    entityName: null,
    cik: null,
    available: false,
    status,
    provider,
    currency: null,
    fiscalPeriod: null,
    filedAt: null,
    fetchedAt: new Date().toISOString(),
    sourceUrl: null,
    note,
    metrics: {
      revenue: emptyMetric('Chiffre d’affaires (annuel)', 'USD'),
      revenueGrowthYoY: emptyMetric('Croissance CA (YoY)', '%'),
      netIncome: emptyMetric('Résultat net', 'USD'),
      netMarginPct: emptyMetric('Marge nette', '%'),
      operatingIncome: emptyMetric('Résultat opérationnel', 'USD'),
      longTermDebt: emptyMetric('Dette à long terme', 'USD'),
      cashAndEquivalents: emptyMetric('Trésorerie & équivalents', 'USD'),
      operatingCashFlow: emptyMetric('Flux de trésorerie opérationnel', 'USD'),
      freeCashFlow: emptyMetric('Free Cash Flow (OCF - CapEx)', 'USD'),
      stockholdersEquity: emptyMetric('Fonds propres', 'USD'),
      totalAssets: emptyMetric('Total actif', 'USD'),
      debtToEquity: emptyMetric('Dette LT / Fonds propres', 'ratio'),
      roePct: emptyMetric('ROE (Résultat net / FP)', '%'),
      roaPct: emptyMetric('ROA (Résultat net / Actif)', '%'),
      epsDiluted: emptyMetric('BPA dilué (EPS)', 'USD/action'),
      dividendsPaid: emptyMetric('Dividendes versés', 'USD'),
    },
  };
}

interface SecFactUnit {
  end?: string;
  start?: string;
  val?: number;
  accn?: string;
  fy?: number;
  fp?: string;
  form?: string;
  filed?: string;
  frame?: string;
}

interface SecCompanyFacts {
  entityName?: string;
  facts?: {
    'us-gaap'?: Record<string, { units?: Record<string, SecFactUnit[]> }>;
  };
}

function extractAnnualFacts(
  gaap: Record<string, { units?: Record<string, SecFactUnit[]> }> | undefined,
  concepts: string[],
  unitKey = 'USD',
  isDuration = true
): SecFactUnit[] {
  if (!gaap) return [];
  for (const concept of concepts) {
    const arr = gaap[concept]?.units?.[unitKey];
    if (!arr || arr.length === 0) continue;
    const annual = arr.filter((item) => {
      if (typeof item.val !== 'number' || !Number.isFinite(item.val)) return false;
      const is10k = item.form === '10-K' || item.form === '20-F';
      if (!is10k) return false;
      if (!isDuration) return true;
      if (item.start && item.end) {
        const days = (Date.parse(item.end) - Date.parse(item.start)) / 86_400_000;
        return days >= 300 && days <= 400;
      }
      return item.fp === 'FY';
    });
    if (annual.length === 0) continue;
    // Deduplicate by end date keeping latest filed
    const byEnd = new Map<string, SecFactUnit>();
    for (const item of annual) {
      const key = item.end ?? String(item.fy ?? '');
      const prev = byEnd.get(key);
      if (!prev || (item.filed ?? '') > (prev.filed ?? '')) {
        byEnd.set(key, item);
      }
    }
    return Array.from(byEnd.values()).sort((a, b) => (b.end ?? '').localeCompare(a.end ?? ''));
  }
  return [];
}

function metricFromFact(
  label: string,
  fact: SecFactUnit | undefined,
  unit: string,
  formatter: (v: number | null) => string,
  currency: string | null = 'USD'
): FundamentalMetricValue {
  if (!fact || typeof fact.val !== 'number') {
    return emptyMetric(label, unit, 'SEC EDGAR (absent du dépôt)');
  }
  return {
    label,
    value: fact.val,
    unit,
    currency,
    period: fact.fy ? `FY${fact.fy} (${fact.end ?? ''})` : (fact.end ?? null),
    filedAt: fact.filed ?? null,
    source: `SEC EDGAR ${fact.form ?? '10-K'}`,
    formatted: formatter(fact.val),
  };
}

function parseFredCsv(csvText: string): Array<{ date: string; value: number }> {
  const rows: Array<{ date: string; value: number }> = [];
  for (const line of csvText.split(/\r?\n/).slice(1)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [date, rawVal] = trimmed.split(',');
    if (!date || !rawVal || rawVal === '.') continue;
    const val = Number(rawVal);
    if (Number.isFinite(val)) {
      rows.push({ date: date.trim(), value: val });
    }
  }
  return rows;
}

function parseEcbCsv(csvText: string): Array<{ date: string; value: number }> {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  const dateIdx = headers.indexOf('TIME_PERIOD');
  const valIdx = headers.indexOf('OBS_VALUE');
  if (dateIdx === -1 || valIdx === -1) return [];
  const rows: Array<{ date: string; value: number }> = [];
  for (const line of lines.slice(1)) {
    const cols = line.split(',');
    const date = cols[dateIdx]?.trim().replace(/^"|"$/g, '');
    const val = Number(cols[valIdx]?.trim().replace(/^"|"$/g, ''));
    if (date && Number.isFinite(val)) {
      rows.push({ date, value: val });
    }
  }
  return rows;
}

export class FundamentalAndMacroService {
  private readonly secCache = new Map<string, { expiresAtMs: number; data: FundamentalMetricsSnapshot }>();
  private macroCache: { expiresAtMs: number; fetchedAt: string; indicators: MacroIndicatorEntry[] } | null = null;

  clearCache(): void {
    this.secCache.clear();
    this.macroCache = null;
  }

  async getFundamentals(
    rawSymbol: string,
    fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init)
  ): Promise<FundamentalMetricsSnapshot> {
    const symbol = rawSymbol.trim().toUpperCase();
    const entry = US_EQUITY_CIK_MAP[symbol];
    if (!entry) {
      return makeEmptySnapshot(
        symbol,
        'INSUFFICIENT_DATA',
        `Données fondamentales publiques SEC EDGAR disponibles uniquement pour les actions américaines répertoriées (${Object.keys(US_EQUITY_CIK_MAP).slice(0, 8).join(', ')}…). Aucun ratio n’est inventé pour ${symbol}.`
      );
    }

    const nowMs = Date.now();
    const cached = this.secCache.get(symbol);
    if (cached && cached.expiresAtMs > nowMs) {
      return cached.data;
    }

    // Strict SSRF-safe URL built exclusively from validated 10-digit numeric CIK in US_EQUITY_CIK_MAP
    if (!/^\d{10}$/.test(entry.cik)) {
      return makeEmptySnapshot(symbol, 'ERROR', 'Identifiant CIK invalide.');
    }
    const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${entry.cik}.json`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);

    try {
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': secUserAgent(),
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        return makeEmptySnapshot(
          symbol,
          'UNAVAILABLE',
          `SEC EDGAR indisponible pour ${symbol} (HTTP ${res.status}).`
        );
      }
      const json = (await res.json()) as SecCompanyFacts;
      const gaap = json.facts?.['us-gaap'];

      const revenues = extractAnnualFacts(gaap, [
        'RevenueFromContractWithCustomerExcludingAssessedTax',
        'Revenues',
        'SalesRevenueNet',
        'RevenueFromContractWithCustomerIncludingAssessedTax',
      ]);
      const netIncomes = extractAnnualFacts(gaap, ['NetIncomeLoss', 'ProfitLoss']);
      const opIncomes = extractAnnualFacts(gaap, ['OperatingIncomeLoss']);
      const ltDebt = extractAnnualFacts(
        gaap,
        ['LongTermDebtNoncurrent', 'LongTermDebt', 'LongTermDebtAndCapitalLeaseObligations'],
        'USD',
        false
      );
      const cash = extractAnnualFacts(
        gaap,
        ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsAndShortTermInvestments'],
        'USD',
        false
      );
      const ocf = extractAnnualFacts(gaap, ['NetCashProvidedByUsedInOperatingActivities']);
      const capex = extractAnnualFacts(gaap, [
        'PaymentsToAcquirePropertyPlantAndEquipment',
        'PaymentsToAcquireProductiveAssets',
      ]);
      const equity = extractAnnualFacts(
        gaap,
        ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
        'USD',
        false
      );
      const assets = extractAnnualFacts(gaap, ['Assets'], 'USD', false);
      const eps = extractAnnualFacts(gaap, ['EarningsPerShareDiluted'], 'USD/shares');
      const dividends = extractAnnualFacts(gaap, [
        'PaymentsOfDividendsCommonStock',
        'PaymentsOfDividends',
      ]);

      const rev0 = revenues[0];
      const rev1 = revenues[1];
      const ni0 = netIncomes[0];
      const op0 = opIncomes[0];
      const debt0 = ltDebt[0];
      const cash0 = cash[0];
      const ocf0 = ocf[0];
      const capex0 = capex[0];
      const eq0 = equity[0];
      const ast0 = assets[0];
      const eps0 = eps[0];
      const div0 = dividends[0];

      const revGrowth =
        rev0?.val !== undefined && rev1?.val !== undefined && rev1.val > 0
          ? Number((((rev0.val - rev1.val) / rev1.val) * 100).toFixed(2))
          : null;
      const netMargin =
        ni0?.val !== undefined && rev0?.val !== undefined && rev0.val > 0
          ? Number(((ni0.val / rev0.val) * 100).toFixed(2))
          : null;
      const fcfVal =
        ocf0?.val !== undefined && capex0?.val !== undefined
          ? ocf0.val - Math.abs(capex0.val)
          : null;
      const dte =
        debt0?.val !== undefined && eq0?.val !== undefined && eq0.val > 0
          ? Number((debt0.val / eq0.val).toFixed(2))
          : null;
      const roe =
        ni0?.val !== undefined && eq0?.val !== undefined && eq0.val > 0
          ? Number(((ni0.val / eq0.val) * 100).toFixed(2))
          : null;
      const roa =
        ni0?.val !== undefined && ast0?.val !== undefined && ast0.val > 0
          ? Number(((ni0.val / ast0.val) * 100).toFixed(2))
          : null;

      const latestAnchor = rev0 ?? ni0 ?? ast0;
      const fiscalPeriod = latestAnchor?.fy
        ? `FY${latestAnchor.fy} (clôture ${latestAnchor.end ?? ''})`
        : (latestAnchor?.end ?? null);

      const snapshot: FundamentalMetricsSnapshot = {
        symbol,
        entityName: json.entityName ?? entry.name,
        cik: entry.cik,
        available: Boolean(rev0 || ni0 || ast0),
        status: rev0 || ni0 || ast0 ? 'AVAILABLE' : 'INSUFFICIENT_DATA',
        provider: 'SEC EDGAR Company Facts (US-GAAP XBRL)',
        currency: 'USD',
        fiscalPeriod,
        filedAt: latestAnchor?.filed ?? null,
        fetchedAt: new Date(nowMs).toISOString(),
        sourceUrl: `https://www.sec.gov/edgar/browse/?CIK=${entry.cik}`,
        note: 'Données comptables officielles extraites des dépôts annuels 10-K SEC EDGAR (domaine public, 0 FCFA). Vérifiez toujours la période fiscale et la devise USD.',
        metrics: {
          revenue: metricFromFact('Chiffre d’affaires (annuel)', rev0, 'USD', (v) => formatMoney(v)),
          revenueGrowthYoY: {
            label: 'Croissance CA (YoY)',
            value: revGrowth,
            unit: '%',
            currency: null,
            period: rev0 && rev1 ? `${rev1.end?.slice(0, 4)} → ${rev0.end?.slice(0, 4)}` : null,
            filedAt: rev0?.filed ?? null,
            source: 'Calculé depuis SEC EDGAR 10-K',
            formatted: formatPct(revGrowth),
          },
          netIncome: metricFromFact('Résultat net', ni0, 'USD', (v) => formatMoney(v)),
          netMarginPct: {
            label: 'Marge nette',
            value: netMargin,
            unit: '%',
            currency: null,
            period: fiscalPeriod,
            filedAt: ni0?.filed ?? null,
            source: 'Calculé depuis SEC EDGAR 10-K',
            formatted: formatPct(netMargin),
          },
          operatingIncome: metricFromFact('Résultat opérationnel', op0, 'USD', (v) => formatMoney(v)),
          longTermDebt: metricFromFact('Dette à long terme', debt0, 'USD', (v) => formatMoney(v)),
          cashAndEquivalents: metricFromFact('Trésorerie & équivalents', cash0, 'USD', (v) => formatMoney(v)),
          operatingCashFlow: metricFromFact('Flux opérationnel (OCF)', ocf0, 'USD', (v) => formatMoney(v)),
          freeCashFlow: {
            label: 'Free Cash Flow (OCF - CapEx)',
            value: fcfVal,
            unit: 'USD',
            currency: 'USD',
            period: fiscalPeriod,
            filedAt: ocf0?.filed ?? null,
            source: 'Calculé depuis SEC EDGAR 10-K',
            formatted: formatMoney(fcfVal),
          },
          stockholdersEquity: metricFromFact('Fonds propres', eq0, 'USD', (v) => formatMoney(v)),
          totalAssets: metricFromFact('Total actif', ast0, 'USD', (v) => formatMoney(v)),
          debtToEquity: {
            label: 'Dette LT / Fonds propres',
            value: dte,
            unit: 'ratio',
            currency: null,
            period: fiscalPeriod,
            filedAt: debt0?.filed ?? null,
            source: 'Calculé depuis SEC EDGAR 10-K',
            formatted: dte !== null ? `${dte.toFixed(2)}x` : 'Données indisponibles',
          },
          roePct: {
            label: 'ROE',
            value: roe,
            unit: '%',
            currency: null,
            period: fiscalPeriod,
            filedAt: ni0?.filed ?? null,
            source: 'Calculé depuis SEC EDGAR 10-K',
            formatted: formatPct(roe),
          },
          roaPct: {
            label: 'ROA',
            value: roa,
            unit: '%',
            currency: null,
            period: fiscalPeriod,
            filedAt: ni0?.filed ?? null,
            source: 'Calculé depuis SEC EDGAR 10-K',
            formatted: formatPct(roa),
          },
          epsDiluted: metricFromFact(
            'BPA dilué (EPS)',
            eps0,
            'USD/action',
            (v) => (v !== null ? `${v.toFixed(2)} USD` : 'Données indisponibles')
          ),
          dividendsPaid: metricFromFact('Dividendes versés', div0, 'USD', (v) => formatMoney(v)),
        },
      };

      this.secCache.set(symbol, { expiresAtMs: nowMs + SEC_CACHE_TTL_MS, data: snapshot });
      return snapshot;
    } catch {
      return makeEmptySnapshot(
        symbol,
        'UNAVAILABLE',
        `Délai dépassé ou erreur réseau lors de la lecture SEC EDGAR pour ${symbol}.`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchCsvSeries(
    url: string,
    parser: (text: string) => Array<{ date: string; value: number }>,
    fetchImpl: typeof fetch
  ): Promise<Array<{ date: string; value: number }>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'GreensPlatform/1.0', Accept: 'text/csv,text/plain,*/*' },
      });
      if (!res.ok) return [];
      const text = await res.text();
      return parser(text);
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  async getMacroSnapshot(
    fxAssets: MarketAsset[] = [],
    fetchImpl: typeof fetch = (input, init) => globalThis.fetch(input, init)
  ): Promise<MacroSnapshot> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    let indicators: MacroIndicatorEntry[];
    let cached = false;
    let fetchedAt = nowIso;

    if (this.macroCache && this.macroCache.expiresAtMs > nowMs) {
      indicators = this.macroCache.indicators;
      fetchedAt = this.macroCache.fetchedAt;
      cached = true;
    } else {
      const [fedRows, dgs10Rows, ecbRows] = await Promise.all([
        this.fetchCsvSeries(FRED_FEDFUNDS_URL, parseFredCsv, fetchImpl),
        this.fetchCsvSeries(FRED_DGS10_URL, parseFredCsv, fetchImpl),
        this.fetchCsvSeries(ECB_MRR_URL, parseEcbCsv, fetchImpl),
      ]);

      const toEntry = (
        id: string,
        label: string,
        rows: Array<{ date: string; value: number }>,
        provider: string,
        sourceUrl: string
      ): MacroIndicatorEntry => {
        const last = rows[rows.length - 1];
        const prev = rows[rows.length - 2];
        if (!last) {
          return {
            id,
            label,
            value: null,
            unit: '%',
            asOf: null,
            previousValue: null,
            change: null,
            provider,
            sourceUrl,
            status: 'UNAVAILABLE',
            note: 'Série temporairement indisponible.',
          };
        }
        return {
          id,
          label,
          value: Number(last.value.toFixed(3)),
          unit: '%',
          asOf: last.date,
          previousValue: prev ? Number(prev.value.toFixed(3)) : null,
          change: prev ? Number((last.value - prev.value).toFixed(3)) : null,
          provider,
          sourceUrl,
          status: 'AVAILABLE',
        };
      };

      indicators = [
        toEntry(
          'FEDFUNDS',
          'Taux directeur Fed (Effective Fed Funds)',
          fedRows,
          'FRED (Federal Reserve Bank of St. Louis)',
          'https://fred.stlouisfed.org/series/FEDFUNDS'
        ),
        toEntry(
          'DGS10',
          'Rendement Trésor US 10 ans',
          dgs10Rows,
          'FRED (US Treasury)',
          'https://fred.stlouisfed.org/series/DGS10'
        ),
        toEntry(
          'ECB_MRR',
          'Taux directeur BCE (Refinancement principal)',
          ecbRows,
          'Banque Centrale Européenne (Data Portal)',
          'https://data.ecb.europa.eu'
        ),
      ];

      if (indicators.some((i) => i.status === 'AVAILABLE')) {
        this.macroCache = { expiresAtMs: nowMs + MACRO_CACHE_TTL_MS, fetchedAt: nowIso, indicators };
      }
    }

    const keySymbols = new Set(['EURUSD', 'USDXOF', 'EURXOF', 'USDNGN', 'USDZAR']);
    const keyFxRates = fxAssets
      .filter((a) => keySymbols.has(a.symbol.toUpperCase()))
      .map((a) => ({
        symbol: a.symbol,
        price: a.price,
        changePercent: a.changePercent,
        currency: a.currency,
        provider: a.provider ?? a.dataSourceLabel,
        asOf: a.sessionDate ?? a.sourceTimestamp ?? a.lastUpdated,
      }));

    return {
      fetchedAt,
      cached,
      indicators,
      keyFxRates,
      disclaimer:
        'Indicateurs macroéconomiques publics gratuits (FRED, BCE, FX BCE / ExchangeRate-API). Donnés à titre informatif avec leur date officielle d’observation.',
    };
  }
}

export const defaultFundamentalAndMacroService = new FundamentalAndMacroService();
