import crypto from 'node:crypto';
import type {
  AssetCategory,
  GlobalGeographicRegion,
  ImportedOhlcvDataset,
  MarketAsset,
  MarketRegion,
  OhlcvCandle,
  OhlcvInterval,
  TradingViewCsvIndicatorColumns,
} from '../../../shared/types.ts';
import {
  extractMetadataFromTradingViewFilename,
  inferFxQuoteCurrency,
} from '../../../shared/tradingViewFilename.ts';

export { extractMetadataFromTradingViewFilename };

export interface ParseTradingViewCsvOptions {
  symbol?: string;
  name?: string;
  exchange?: string;
  exchangeCode?: string;
  country?: string;
  region?: MarketRegion;
  geographicRegion?: GlobalGeographicRegion;
  category?: AssetCategory;
  currency?: string;
  interval?: OhlcvInterval;
  timezone?: string;
  sourceLabel?: string;
  fileName?: string;
}

export type ParseTradingViewCsvResult =
  | {
      ok: true;
      dataset: ImportedOhlcvDataset;
      asset: MarketAsset;
    }
  | {
      ok: false;
      error: string;
      details?: string[];
    };

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function detectDelimiter(headerLine: string): string {
  const commas = (headerLine.match(/,/g) ?? []).length;
  const semis = (headerLine.match(/;/g) ?? []).length;
  const tabs = (headerLine.match(/\t/g) ?? []).length;
  if (semis > commas && semis >= tabs) return ';';
  if (tabs > commas && tabs > semis) return '\t';
  return ',';
}

function parseTimestampToIso(
  raw: string
): { iso: string; ms: number; detectedTz?: string } | null {
  const clean = raw.trim().replace(/^"|"$/g, '');
  if (!clean) return null;

  // Unix timestamp in seconds or milliseconds (UTC)
  if (/^-?\d+(\.\d+)?$/.test(clean)) {
    const num = Number(clean);
    if (!Number.isFinite(num) || num <= 0) return null;
    const ms = num > 1e12 ? num : num * 1000;
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return null;
    return { iso: d.toISOString(), ms: d.getTime(), detectedTz: 'UTC (Unix)' };
  }

  let detectedTz: string | undefined;
  const offsetMatch = clean.match(/([+-]\d{2}:?\d{2}|Z)$/i);
  if (offsetMatch) {
    detectedTz = offsetMatch[1].toUpperCase() === 'Z' ? 'UTC' : `UTC${offsetMatch[1]}`;
  }

  // YYYY-MM-DD or YYYY-MM-DD HH:mm(:ss)? or ISO
  const hasTz = Boolean(offsetMatch);
  const normalized =
    clean.includes(' ') && !clean.includes('T')
      ? clean.replace(' ', 'T') + (hasTz ? '' : 'Z')
      : /^\d{4}-\d{2}-\d{2}$/.test(clean)
        ? `${clean}T00:00:00.000Z`
        : clean;
  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms)) return null;
  return { iso: new Date(ms).toISOString(), ms, detectedTz };
}

function parseNumericCell(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const clean = raw.trim().replace(/^"|"$/g, '').replace(/\s+/g, '');
  if (!clean || clean === 'NaN' || clean === 'null' || clean === '-') return null;
  const num = Number(clean);
  return Number.isFinite(num) ? num : null;
}

function inferIntervalFromCandles(candles: OhlcvCandle[]): OhlcvInterval {
  if (candles.length < 2) return '1D';
  const diffsMs: number[] = [];
  for (let i = 1; i < Math.min(candles.length, 40); i += 1) {
    const prev = Date.parse(candles[i - 1].timestamp);
    const curr = Date.parse(candles[i].timestamp);
    const delta = curr - prev;
    if (Number.isFinite(delta) && delta > 0) {
      diffsMs.push(delta);
    }
  }
  if (diffsMs.length === 0) return '1D';
  diffsMs.sort((a, b) => a - b);
  const median = diffsMs[Math.floor(diffsMs.length / 2)];
  const mins = median / 60_000;

  if (mins <= 2) return '1m';
  if (mins <= 8) return '5m';
  if (mins <= 25) return '15m';
  if (mins <= 90) return '1h';
  if (mins <= 360) return '4h';
  if (mins <= 60 * 24 * 3) return '1D';
  if (mins <= 60 * 24 * 12) return '1W';
  return '1M';
}

function estimateMissingBars(
  candles: OhlcvCandle[],
  interval: OhlcvInterval
): { missingEstimate: number; sampleGapDates: string[] } {
  if (candles.length < 3) return { missingEstimate: 0, sampleGapDates: [] };
  const sampleGapDates: string[] = [];
  let missingEstimate = 0;

  if (interval === '1D') {
    for (let i = 1; i < candles.length; i += 1) {
      const prevMs = Date.parse(candles[i - 1].timestamp);
      const currMs = Date.parse(candles[i].timestamp);
      const diffDays = Math.round((currMs - prevMs) / (24 * 3_600_000));
      if (diffDays <= 4) continue; // week-end (3j) + jour férié isolé (4j) tolérés
      // Compte les jours ouvrés strictement intermédiaires (lun-ven)
      let weekdaysBetween = 0;
      for (let d = 1; d < diffDays; d += 1) {
        const day = new Date(prevMs + d * 24 * 3_600_000).getUTCDay();
        if (day !== 0 && day !== 6) weekdaysBetween += 1;
      }
      if (weekdaysBetween >= 2) {
        missingEstimate += weekdaysBetween;
        if (sampleGapDates.length < 3) {
          sampleGapDates.push(`${candles[i - 1].date}→${candles[i].date}`);
        }
      }
    }
    return { missingEstimate, sampleGapDates };
  }

  const expectedMsMap: Record<Exclude<OhlcvInterval, '1D'>, number> = {
    '1m': 60_000,
    '5m': 5 * 60_000,
    '15m': 15 * 60_000,
    '1h': 60 * 60_000,
    '4h': 4 * 60 * 60_000,
    '1W': 7 * 24 * 3_600_000,
    '1M': 30 * 24 * 3_600_000,
  };
  const expected = expectedMsMap[interval];
  // Pour l'intraday, les fermetures de nuit/week-end (> 14h) sont normales sur actions/FX
  const isIntraday = interval === '1m' || interval === '5m' || interval === '15m' || interval === '1h' || interval === '4h';
  for (let i = 1; i < candles.length; i += 1) {
    const prevMs = Date.parse(candles[i - 1].timestamp);
    const currMs = Date.parse(candles[i].timestamp);
    const delta = currMs - prevMs;
    if (isIntraday && delta > 14 * 3_600_000) continue;
    if (delta > expected * 1.6) {
      const missed = Math.max(1, Math.round(delta / expected) - 1);
      missingEstimate += missed;
      if (sampleGapDates.length < 3) {
        sampleGapDates.push(`${candles[i - 1].timestamp.slice(0, 16)}→${candles[i].timestamp.slice(0, 16)}`);
      }
    }
  }
  return { missingEstimate, sampleGapDates };
}

function inferExchangeDefaults(
  symbol: string,
  opts: ParseTradingViewCsvOptions
): {
  exchange: string;
  exchangeCode: string;
  region: MarketRegion;
  geographicRegion: GlobalGeographicRegion;
  currency: string;
  country?: string;
} {
  const upper = symbol.trim().toUpperCase();
  let region: MarketRegion = opts.region ?? 'GLOBAL';
  let geographicRegion: GlobalGeographicRegion = opts.geographicRegion ?? 'NORTH_AMERICA';
  let exchangeCode = opts.exchangeCode?.trim().toUpperCase() || '';
  let exchange = opts.exchange?.trim() || '';
  let currency = opts.currency?.trim().toUpperCase() || '';

  if (upper.endsWith('.BRVM') || exchangeCode === 'BRVM') {
    region = opts.region ?? 'BRVM';
    geographicRegion = opts.geographicRegion ?? 'AFRICA';
    exchangeCode = exchangeCode || 'BRVM';
    exchange = exchange || 'BRVM (Abidjan)';
    currency = currency || 'XOF';
  } else if (upper.endsWith('.NGX') || exchangeCode === 'NGX') {
    region = opts.region ?? 'NGX';
    geographicRegion = opts.geographicRegion ?? 'AFRICA';
    exchangeCode = exchangeCode || 'NGX';
    exchange = exchange || 'NGX (Lagos)';
    currency = currency || 'NGN';
  } else if (upper.endsWith('.JSE') || upper.endsWith('.JO') || exchangeCode === 'JSE') {
    region = opts.region ?? 'JSE';
    geographicRegion = opts.geographicRegion ?? 'AFRICA';
    exchangeCode = exchangeCode || 'JSE';
    exchange = exchange || 'JSE (Johannesburg)';
    currency = currency || 'ZAR';
  } else if (upper.endsWith('.PA') || exchangeCode === 'XPAR' || exchangeCode === 'EURONEXT') {
    geographicRegion = opts.geographicRegion ?? 'EUROPE';
    exchangeCode = exchangeCode || 'XPAR';
    exchange = exchange || 'Euronext Paris';
    currency = currency || 'EUR';
  } else if (upper.endsWith('.AS') || exchangeCode === 'XAMS') {
    geographicRegion = opts.geographicRegion ?? 'EUROPE';
    exchangeCode = exchangeCode || 'XAMS';
    exchange = exchange || 'Euronext Amsterdam';
    currency = currency || 'EUR';
  } else if (upper.endsWith('.L') || exchangeCode === 'XLON' || exchangeCode === 'LSE') {
    geographicRegion = opts.geographicRegion ?? 'EUROPE';
    exchangeCode = exchangeCode || 'XLON';
    exchange = exchange || 'London Stock Exchange (LSE)';
    currency = currency || 'GBP';
  } else if (upper.endsWith('.DE') || exchangeCode === 'XETR') {
    geographicRegion = opts.geographicRegion ?? 'EUROPE';
    exchangeCode = exchangeCode || 'XETR';
    exchange = exchange || 'Deutsche Börse / Xetra';
    currency = currency || 'EUR';
  } else if (upper.endsWith('.SW') || exchangeCode === 'XSWX' || exchangeCode === 'SIX') {
    geographicRegion = opts.geographicRegion ?? 'EUROPE';
    exchangeCode = exchangeCode || 'XSWX';
    exchange = exchange || 'SIX Swiss Exchange';
    currency = currency || 'CHF';
  } else if (upper.endsWith('.TO') || exchangeCode === 'TSX') {
    geographicRegion = opts.geographicRegion ?? 'NORTH_AMERICA';
    exchangeCode = exchangeCode || 'TSX';
    exchange = exchange || 'Toronto Stock Exchange';
    currency = currency || 'CAD';
  } else if (upper.endsWith('.T') || exchangeCode === 'XTKS') {
    geographicRegion = opts.geographicRegion ?? 'ASIA_PACIFIC';
    exchangeCode = exchangeCode || 'XTKS';
    exchange = exchange || 'Tokyo Stock Exchange';
    currency = currency || 'JPY';
  } else if (upper.endsWith('.HK') || exchangeCode === 'XHKG') {
    geographicRegion = opts.geographicRegion ?? 'ASIA_PACIFIC';
    exchangeCode = exchangeCode || 'XHKG';
    exchange = exchange || 'Hong Kong Stock Exchange';
    currency = currency || 'HKD';
  } else if (['NASDAQ', 'NYSE', 'AMEX', 'ARCA', 'BATS'].includes(exchangeCode)) {
    geographicRegion = opts.geographicRegion ?? 'NORTH_AMERICA';
    exchange = exchange || exchangeCode;
    currency = currency || 'USD';
  } else {
    const fxQuote = inferFxQuoteCurrency(upper);
    exchangeCode = exchangeCode || (fxQuote ? 'FX' : 'TRADINGVIEW_CSV');
    exchange = exchange || (fxQuote ? 'FX (TradingView CSV)' : 'TradingView / Import CSV');
    currency = currency || fxQuote || 'USD';
  }

  return {
    exchange,
    exchangeCode,
    region,
    geographicRegion,
    currency,
    country: opts.country,
  };
}

export function datasetToMarketAsset(dataset: ImportedOhlcvDataset): MarketAsset {
  const latest = dataset.candles[dataset.candles.length - 1];
  const prev = dataset.candles.length > 1 ? dataset.candles[dataset.candles.length - 2] : latest;
  const change = Number((latest.close - prev.close).toFixed(4));
  const changePercent =
    prev.close > 0 ? Number(((change / prev.close) * 100).toFixed(2)) : 0;

  return {
    symbol: dataset.symbol,
    name: dataset.name,
    region: dataset.region,
    exchange: dataset.exchange,
    exchangeCode: dataset.exchangeCode,
    ...(dataset.country ? { country: dataset.country } : {}),
    geographicRegion: dataset.geographicRegion,
    category: dataset.category,
    currency: dataset.currency,
    price: latest.close,
    change,
    changePercent,
    dayHigh: latest.high,
    dayLow: latest.low,
    volumeLabel:
      typeof latest.volume === 'number'
        ? `${Math.round(latest.volume).toLocaleString('fr-FR')} (CSV)`
        : 'Volume N/D (CSV)',
    isDemo: false,
    provider: dataset.sourceLabel,
    dataType: 'imported_ohlcv',
    freshnessStatus: 'IMPORTED',
    dataStatus: 'IMPORTED',
    dataSourceLabel: `${dataset.sourceLabel} (${dataset.interval} · ${dataset.barCount} bougies)`,
    sessionDate: dataset.periodEnd.slice(0, 10),
    sourceTimestamp: latest.timestamp,
    fetchedAt: dataset.importedAt,
    lastUpdated: latest.timestamp,
    validationStatus: dataset.validationWarnings.length > 0 ? 'SUSPECT' : 'VALID',
    validationIssues: dataset.validationWarnings,
    interval: dataset.interval,
    candles: dataset.candles,
    ...(dataset.latestTvIndicators
      ? { importedTvIndicators: dataset.latestTvIndicators }
      : {}),
    history: dataset.candles.map((c) => ({
      date:
        dataset.interval === '1D' || dataset.interval === '1W' || dataset.interval === '1M'
          ? c.date
          : c.timestamp,
      value: c.close,
      ...(typeof c.volume === 'number' ? { volume: c.volume } : {}),
    })),
  };
}

function findIndicatorColumn(
  headersLower: string[],
  exactMatches: string[],
  regexPatterns: RegExp[],
  excludePatterns: RegExp[] = []
): number {
  const isExcluded = (h: string) => excludePatterns.some((rx) => rx.test(h));
  const exact = headersLower.findIndex((h) => !isExcluded(h) && exactMatches.includes(h));
  if (exact !== -1) return exact;
  return headersLower.findIndex(
    (h) => !isExcluded(h) && regexPatterns.some((rx) => rx.test(h))
  );
}

export function parseTradingViewOhlcvCsv(
  csvText: string,
  options: ParseTradingViewCsvOptions = {}
): ParseTradingViewCsvResult {
  const stripped = csvText.replace(/^\uFEFF/, '').trim();
  if (!stripped) {
    return { ok: false, error: 'Le fichier CSV est vide.' };
  }

  const lines = stripped
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 3) {
    return {
      ok: false,
      error: 'Le CSV doit contenir un en-tête et au moins 2 bougies OHLCV valides.',
    };
  }

  const delimiter = detectDelimiter(lines[0]);
  const rawHeaders = splitCsvLine(lines[0], delimiter);
  const headersLower = rawHeaders.map((h) => h.toLowerCase().replace(/^"|"$/g, '').trim());

  const fileMeta = extractMetadataFromTradingViewFilename(options.fileName);

  // Détection optionnelle du symbole dans une colonne dédiée
  const symbolColIdx = headersLower.findIndex((h) =>
    ['symbol', 'ticker', 'symbole', 'instrument'].includes(h)
  );
  let csvColumnSymbol: string | undefined;
  if (symbolColIdx !== -1) {
    const firstDataCols = splitCsvLine(lines[1], delimiter);
    const candidate = (firstDataCols[symbolColIdx] ?? '')
      .trim()
      .replace(/^"|"$/g, '')
      .toUpperCase();
    if (candidate) {
      const colonParts = candidate.split(':');
      csvColumnSymbol = colonParts[colonParts.length - 1];
    }
  }

  const rawSymbol = options.symbol?.trim() || fileMeta.symbol || csvColumnSymbol || '';
  const autoDetectedSymbol = !options.symbol?.trim() && Boolean(rawSymbol);
  const cleanSymbol = rawSymbol.toUpperCase();
  if (!cleanSymbol || !/^[A-Z0-9._:-]{1,20}$/.test(cleanSymbol)) {
    return {
      ok: false,
      error:
        'Symbole invalide ou introuvable. Renseignez un symbole (ex. AAPL, EURUSD, SNTS.BRVM) ou utilisez un nom de fichier TradingView standard (ex. NASDAQ_AAPL, 1D.csv).',
    };
  }

  const timeIdx = headersLower.findIndex((h) =>
    ['time', 'date', 'datetime', 'timestamp', 'date/time'].includes(h)
  );
  const openIdx = headersLower.findIndex((h) => h === 'open' || h === 'ouverture');
  const highIdx = headersLower.findIndex((h) => h === 'high' || h === 'haut');
  const lowIdx = headersLower.findIndex((h) => h === 'low' || h === 'bas');
  const closeIdx = headersLower.findIndex(
    (h) => h === 'close' || h === 'cloture' || h === 'clôture'
  );
  // Priorité stricte à "volume" / "vol" pour ne pas capter "volume ma"
  let volumeIdx = headersLower.findIndex((h) => h === 'volume' || h === 'vol');
  if (volumeIdx === -1) {
    volumeIdx = headersLower.findIndex(
      (h) => h.startsWith('volume') && !h.includes('ma') && !h.includes('osc')
    );
  }

  if (timeIdx === -1 || openIdx === -1 || highIdx === -1 || lowIdx === -1 || closeIdx === -1) {
    return {
      ok: false,
      error:
        'Colonnes OHLCV obligatoires manquantes. Le CSV TradingView doit inclure time (ou date), open, high, low, close.',
      details: [`En-têtes détectés : ${rawHeaders.join(', ')}`],
    };
  }

  const sma200Idx = findIndicatorColumn(
    headersLower,
    ['sma 200', 'sma200', 'ma 200', 'ma200', 'sma(200)', 'ma(200)'],
    [/\b(?:s?ma)\s*\(?200\)?\b/],
    [/macd/, /volume/, /ema/]
  );
  const sma50Idx = findIndicatorColumn(
    headersLower,
    ['sma 50', 'sma50', 'ma 50', 'ma50', 'sma(50)', 'ma(50)'],
    [/\b(?:s?ma)\s*\(?50\)?\b/],
    [/macd/, /volume/, /ema/]
  );
  let sma20Idx = findIndicatorColumn(
    headersLower,
    ['sma 20', 'sma20', 'ma 20', 'ma20', 'sma(20)', 'ma(20)'],
    [/\b(?:s?ma)\s*\(?20\)?\b/],
    [/macd/, /volume/, /ema/, /200/]
  );
  if (sma20Idx === -1) {
    sma20Idx = headersLower.findIndex((h) => h === 'sma' || h === 'ma');
  }
  const rsiIdx = findIndicatorColumn(
    headersLower,
    ['rsi 14', 'rsi14', 'rsi', 'rsi(14)'],
    [/\brsi(?:\s*\(?14\)?)?\b/],
    [/rsi-based ma/, /divergence/, /upper/, /lower/]
  );
  const macdLineIdx = findIndicatorColumn(
    headersLower,
    ['macd', 'macd line', 'macd_line'],
    [/\bmacd\b(?!.*(?:signal|hist))/],
    [/signal/, /hist/]
  );
  const macdSignalIdx = findIndicatorColumn(
    headersLower,
    ['signal', 'macd signal', 'signal line', 'macd_signal'],
    [/\bmacd.*signal\b/, /\bsignal(?:\s*line)?\b/],
    [/hist/]
  );
  const macdHistIdx = findIndicatorColumn(
    headersLower,
    ['histogram', 'macd hist', 'macd histogram', 'hist'],
    [/\bhistogram\b/, /\bmacd.*hist\b/]
  );
  const volIndIdx = findIndicatorColumn(
    headersLower,
    ['volatility', 'volatilite', 'volatilité', 'hv', 'historical volatility'],
    [/\bvolatilit[yeé]\b/]
  );

  const parsedRows: Array<{
    ms: number;
    candle: OhlcvCandle;
    tvInd?: TradingViewCsvIndicatorColumns;
  }> = [];
  const warnings: string[] = [];
  const rowErrors: string[] = [];
  const detectedTimezones = new Set<string>();

  for (let lineNo = 1; lineNo < lines.length; lineNo += 1) {
    const cols = splitCsvLine(lines[lineNo], delimiter);
    const ts = parseTimestampToIso(cols[timeIdx] ?? '');
    const open = parseNumericCell(cols[openIdx]);
    const high = parseNumericCell(cols[highIdx]);
    const low = parseNumericCell(cols[lowIdx]);
    const close = parseNumericCell(cols[closeIdx]);
    const volume = volumeIdx !== -1 ? parseNumericCell(cols[volumeIdx]) : null;

    if (!ts || open === null || high === null || low === null || close === null) {
      rowErrors.push(`Ligne ${lineNo + 1} ignorée (date ou valeur OHLC invalide).`);
      continue;
    }
    if (ts.detectedTz) detectedTimezones.add(ts.detectedTz);

    if (open <= 0 || high <= 0 || low <= 0 || close <= 0) {
      return {
        ok: false,
        error: `Prix négatif ou nul détecté à la ligne ${lineNo + 1} : rejeté par validation.`,
      };
    }

    if (high < low || high < Math.max(open, close) || low > Math.min(open, close)) {
      return {
        ok: false,
        error: `Incohérence OHLC à la ligne ${lineNo + 1} (high=${high}, low=${low}, open=${open}, close=${close}).`,
      };
    }

    if (volume !== null && volume < 0) {
      return {
        ok: false,
        error: `Volume négatif détecté à la ligne ${lineNo + 1}.`,
      };
    }

    const tvInd: TradingViewCsvIndicatorColumns = {};
    const vSma20 = sma20Idx !== -1 ? parseNumericCell(cols[sma20Idx]) : null;
    const vSma50 = sma50Idx !== -1 ? parseNumericCell(cols[sma50Idx]) : null;
    const vSma200 = sma200Idx !== -1 ? parseNumericCell(cols[sma200Idx]) : null;
    const vRsi = rsiIdx !== -1 ? parseNumericCell(cols[rsiIdx]) : null;
    const vMacd = macdLineIdx !== -1 ? parseNumericCell(cols[macdLineIdx]) : null;
    const vSig = macdSignalIdx !== -1 ? parseNumericCell(cols[macdSignalIdx]) : null;
    const vHist = macdHistIdx !== -1 ? parseNumericCell(cols[macdHistIdx]) : null;
    const vVol = volIndIdx !== -1 ? parseNumericCell(cols[volIndIdx]) : null;

    if (vSma20 !== null) tvInd.sma20 = vSma20;
    if (vSma50 !== null) tvInd.sma50 = vSma50;
    if (vSma200 !== null) tvInd.sma200 = vSma200;
    if (vRsi !== null) tvInd.rsi14 = vRsi;
    if (vMacd !== null) tvInd.macdLine = vMacd;
    if (vSig !== null) tvInd.macdSignal = vSig;
    if (vHist !== null) tvInd.macdHistogram = vHist;
    if (vVol !== null) tvInd.volatilityPct = vVol;

    parsedRows.push({
      ms: ts.ms,
      candle: {
        timestamp: ts.iso,
        date: ts.iso.slice(0, 10),
        open,
        high,
        low,
        close,
        ...(volume !== null ? { volume } : {}),
      },
      ...(Object.keys(tvInd).length > 0 ? { tvInd } : {}),
    });
  }

  if (parsedRows.length < 2) {
    return {
      ok: false,
      error: 'Nombre insuffisant de bougies OHLCV valides après validation (< 2 bougies).',
      details: rowErrors.slice(0, 5),
    };
  }

  if (rowErrors.length > 0) {
    warnings.push(`${rowErrors.length} ligne(s) malformée(s) ignorée(s) lors du parsing.`);
  }

  // Chronological check & deduplication
  let outOfOrderCount = 0;
  for (let i = 1; i < parsedRows.length; i += 1) {
    if (parsedRows[i].ms < parsedRows[i - 1].ms) {
      outOfOrderCount += 1;
    }
  }
  if (outOfOrderCount > 0) {
    warnings.push(`Série réordonnée chronologiquement (${outOfOrderCount} inversion(s) de date).`);
  }
  parsedRows.sort((a, b) => a.ms - b.ms);

  const deduped: typeof parsedRows = [];
  let duplicates = 0;
  for (const row of parsedRows) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.ms === row.ms) {
      deduped[deduped.length - 1] = row;
      duplicates += 1;
    } else {
      deduped.push(row);
    }
  }
  if (duplicates > 0) {
    warnings.push(`${duplicates} horodatage(s) dupliqué(s) dédoublonné(s).`);
  }

  const candles = deduped.map((r) => r.candle);
  const autoDetectedInterval = !options.interval;
  const interval = options.interval ?? fileMeta.interval ?? inferIntervalFromCandles(candles);

  // Détection des trous / bougies manquantes
  const gapInfo = estimateMissingBars(candles, interval);
  if (gapInfo.missingEstimate > 0) {
    warnings.push(
      `~${gapInfo.missingEstimate} bougie(s) potentiellement manquante(s) détectée(s) (${gapInfo.sampleGapDates.join(', ')}).`
    );
  }

  // Check extreme bar-to-bar spikes (> 50%)
  for (let i = 1; i < candles.length; i += 1) {
    const pct = Math.abs((candles[i].close - candles[i - 1].close) / candles[i - 1].close) * 100;
    if (pct > 50) {
      warnings.push(
        `Variation extrême détectée le ${candles[i].date} (${pct.toFixed(1)}%) : vérifiez splits ou ajustements.`
      );
      break;
    }
  }

  const mergedOptions: ParseTradingViewCsvOptions = {
    ...options,
    exchangeCode: options.exchangeCode ?? fileMeta.exchangeCode,
    exchange: options.exchange ?? fileMeta.exchange,
    currency: options.currency ?? fileMeta.currency,
  };
  const meta = inferExchangeDefaults(cleanSymbol, mergedOptions);
  const latestTvIndicators = deduped[deduped.length - 1]?.tvInd;
  const sourceTimezone =
    options.timezone?.trim() ||
    (detectedTimezones.size === 1
      ? Array.from(detectedTimezones)[0]
      : detectedTimezones.size > 1
        ? `Mixte (${Array.from(detectedTimezones).join(', ')}) → normalisé UTC`
        : 'UTC (par défaut)');

  // Conservation des MAX_STORED_CANDLES bougies les plus récentes (≈ 20 ans en journalier).
  const MAX_STORED_CANDLES = 5000;
  const stored = candles.slice(-MAX_STORED_CANDLES);
  if (stored.length < candles.length) {
    warnings.push(
      `Fichier de ${candles.length} bougies : seules les ${stored.length} plus récentes sont conservées et analysées (à partir du ${stored[0].timestamp.slice(0, 10)}).`
    );
  }

  const dataset: ImportedOhlcvDataset = {
    id: `csv-${cleanSymbol.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`,
    symbol: cleanSymbol,
    name: options.name?.trim() || `${cleanSymbol} (${meta.exchange})`,
    exchange: meta.exchange,
    exchangeCode: meta.exchangeCode,
    ...(meta.country ? { country: meta.country } : {}),
    region: meta.region,
    geographicRegion: meta.geographicRegion,
    category: options.category ?? (inferFxQuoteCurrency(cleanSymbol) ? 'DEVISE' : 'ACTION'),
    currency: meta.currency,
    interval,
    sourceLabel: options.sourceLabel?.trim() || 'TradingView / Export CSV OHLCV',
    ...(options.fileName ? { fileName: options.fileName } : {}),
    sourceTimezone,
    missingBarsEstimate: gapInfo.missingEstimate,
    autoDetectedSymbol,
    autoDetectedInterval,
    importedAt: new Date().toISOString(),
    periodStart: stored[0].timestamp,
    periodEnd: stored[stored.length - 1].timestamp,
    barCount: stored.length,
    ...(stored.length < candles.length ? { originalBarCount: candles.length } : {}),
    validationWarnings: warnings,
    candles: stored,
    ...(latestTvIndicators ? { latestTvIndicators } : {}),
  };

  const asset = datasetToMarketAsset(dataset);
  return { ok: true, dataset, asset };
}
