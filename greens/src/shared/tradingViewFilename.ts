import type { OhlcvInterval } from './types.ts';

export interface ParsedTradingViewFilenameMeta {
  symbol?: string;
  exchangeCode?: string;
  exchange?: string;
  currency?: string;
  interval?: OhlcvInterval;
}

const EXCHANGE_MAP: Record<string, { code: string; name: string; currency?: string }> = {
  NASDAQ: { code: 'NASDAQ', name: 'NASDAQ', currency: 'USD' },
  NYSE: { code: 'NYSE', name: 'NYSE', currency: 'USD' },
  AMEX: { code: 'AMEX', name: 'NYSE American', currency: 'USD' },
  ARCA: { code: 'ARCA', name: 'NYSE Arca', currency: 'USD' },
  BATS: { code: 'BATS', name: 'Cboe BATS US', currency: 'USD' },
  CBOE: { code: 'CBOE', name: 'Cboe', currency: 'USD' },
  TSX: { code: 'TSX', name: 'Toronto Stock Exchange', currency: 'CAD' },
  TSXV: { code: 'TSXV', name: 'TSX Venture', currency: 'CAD' },
  EURONEXT: { code: 'XPAR', name: 'Euronext', currency: 'EUR' },
  XPAR: { code: 'XPAR', name: 'Euronext Paris', currency: 'EUR' },
  XAMS: { code: 'XAMS', name: 'Euronext Amsterdam', currency: 'EUR' },
  EPA: { code: 'XPAR', name: 'Euronext Paris', currency: 'EUR' },
  LSE: { code: 'XLON', name: 'London Stock Exchange (LSE)', currency: 'GBP' },
  XLON: { code: 'XLON', name: 'London Stock Exchange (LSE)', currency: 'GBP' },
  XETR: { code: 'XETR', name: 'Deutsche Börse / Xetra', currency: 'EUR' },
  FWB: { code: 'XETR', name: 'Deutsche Börse / Frankfurt', currency: 'EUR' },
  SIX: { code: 'XSWX', name: 'SIX Swiss Exchange', currency: 'CHF' },
  MIL: { code: 'XMIL', name: 'Borsa Italiana', currency: 'EUR' },
  TSE: { code: 'XTKS', name: 'Tokyo Stock Exchange', currency: 'JPY' },
  HKEX: { code: 'XHKG', name: 'Hong Kong Stock Exchange', currency: 'HKD' },
  SSE: { code: 'XSHG', name: 'Shanghai Stock Exchange', currency: 'CNY' },
  SZSE: { code: 'XSHE', name: 'Shenzhen Stock Exchange', currency: 'CNY' },
  KRX: { code: 'XKRX', name: 'Korea Exchange', currency: 'KRW' },
  NSE: { code: 'XNSE', name: 'National Stock Exchange of India', currency: 'INR' },
  BSE: { code: 'XBOM', name: 'BSE India', currency: 'INR' },
  ASX: { code: 'XASX', name: 'Australian Securities Exchange', currency: 'AUD' },
  BRVM: { code: 'BRVM', name: 'BRVM (Abidjan)', currency: 'XOF' },
  NGX: { code: 'NGX', name: 'NGX (Lagos)', currency: 'NGN' },
  NSENG: { code: 'NGX', name: 'NGX (Lagos)', currency: 'NGN' },
  JSE: { code: 'JSE', name: 'JSE (Johannesburg)', currency: 'ZAR' },
  EGX: { code: 'EGX', name: 'Egyptian Exchange', currency: 'EGP' },
  CSEMA: { code: 'CSEMA', name: 'Casablanca Stock Exchange', currency: 'MAD' },
  FX: { code: 'FX', name: 'FX (TradingView)' },
  OANDA: { code: 'OANDA', name: 'OANDA FX (TradingView)' },
  FXCM: { code: 'FXCM', name: 'FXCM (TradingView)' },
  IDC: { code: 'IDC', name: 'ICE Data FX (TradingView)' },
  ICE: { code: 'ICE', name: 'ICE (TradingView)' },
  TVC: { code: 'TVC', name: 'TradingView Indices' },
  SP: { code: 'SP', name: 'S&P Indices' },
  DJ: { code: 'DJ', name: 'Dow Jones Indices' },
};

const ISO_CURRENCIES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'CNY', 'HKD',
  'INR', 'KRW', 'ZAR', 'XOF', 'XAF', 'NGN', 'EGP', 'KES', 'GHS', 'MAD',
]);

function mapIntervalToken(rawToken: string): OhlcvInterval | undefined {
  const token = rawToken.trim().toUpperCase();
  if (!token) return undefined;
  if (token === '1' || token === '1M_MIN' || rawToken.trim() === '1m') return '1m';
  if (token === '5' || rawToken.trim() === '5m') return '5m';
  if (token === '15' || rawToken.trim() === '15m') return '15m';
  if (token === '60' || token === '1H' || token === 'H1') return '1h';
  if (token === '240' || token === '4H' || token === 'H4') return '4h';
  if (token === '1D' || token === 'D' || token === '1DAY' || token === 'DAILY') return '1D';
  if (token === '1W' || token === 'W' || token === '1WEEK' || token === 'WEEKLY') return '1W';
  if (rawToken.trim() === '1M' || token === 'M' || token === '1MO' || token === 'MONTHLY') return '1M';
  return undefined;
}

export function inferFxQuoteCurrency(symbol: string): string | undefined {
  const clean = symbol.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (clean.length === 6) {
    const base = clean.slice(0, 3);
    const quote = clean.slice(3, 6);
    if (ISO_CURRENCIES.has(base) && ISO_CURRENCIES.has(quote)) {
      return quote;
    }
  }
  return undefined;
}

/**
 * Extrait symbole, bourse, devise probable et intervalle depuis un nom de fichier CSV TradingView.
 * Exemples pris en charge :
 * - "NASDAQ_AAPL, 1D.csv"
 * - "FX_EURUSD, 60_ab12c.csv"
 * - "NYSE_SPY_1D.csv"
 * - "EURONEXT_MC, 1W.csv"
 * - "BRVM_SNTS, 1D.csv"
 * - "USDXOF, 1D.csv"
 */
export function extractMetadataFromTradingViewFilename(
  fileName?: string
): ParsedTradingViewFilenameMeta {
  if (!fileName || typeof fileName !== 'string') return {};
  const baseName = fileName.trim().split(/[\\/]/).pop() ?? '';
  const withoutExt = baseName.replace(/\.csv$/i, '').trim();
  if (!withoutExt) return {};

  let leftPart = withoutExt;
  let interval: OhlcvInterval | undefined;

  // Format officiel TradingView : "EXCHANGE_SYMBOL, 1D" ou "EXCHANGE_SYMBOL, 60_abcd1"
  const commaIdx = withoutExt.indexOf(',');
  if (commaIdx !== -1) {
    leftPart = withoutExt.slice(0, commaIdx).trim();
    const rightPart = withoutExt.slice(commaIdx + 1).trim();
    const firstRightToken = rightPart.split(/[\s_-]+/)[0] ?? '';
    interval = mapIntervalToken(firstRightToken);
  } else {
    // Format alternatif : "NYSE_SPY_1D" ou "AAPL-1W"
    const suffixMatch = withoutExt.match(/^(.*)[_\-\s](1m|5m|15m|1h|4h|1H|4H|1D|1W|1M|60|240|D|W|M)(?:_[a-f0-9]{4,8})?$/);
    if (suffixMatch && suffixMatch[1]) {
      const candidate = mapIntervalToken(suffixMatch[2]);
      if (candidate) {
        leftPart = suffixMatch[1].trim();
        interval = candidate;
      }
    }
  }

  let exchangeCode: string | undefined;
  let exchange: string | undefined;
  let currency: string | undefined;
  let symbol: string | undefined;

  const normalizedLeft = leftPart.replace(/\s+/g, '').replace(/:/g, '_');
  const underscoreParts = normalizedLeft.split('_').filter(Boolean);

  if (underscoreParts.length >= 2) {
    const maybeEx = underscoreParts[0].toUpperCase();
    const exInfo = EXCHANGE_MAP[maybeEx];
    if (exInfo) {
      exchangeCode = exInfo.code;
      exchange = exInfo.name;
      currency = exInfo.currency;
      symbol = underscoreParts.slice(1).join('.').toUpperCase();
    } else {
      symbol = normalizedLeft.toUpperCase();
    }
  } else if (underscoreParts.length === 1) {
    symbol = underscoreParts[0].toUpperCase();
  }

  if (symbol) {
    // Supprime d'éventuels caractères hors norme tout en préservant ., -, :
    symbol = symbol.replace(/[^A-Z0-9._:-]/g, '').slice(0, 20);
    if (!symbol) symbol = undefined;
  }

  if (symbol && !currency) {
    currency = inferFxQuoteCurrency(symbol);
  }

  return {
    ...(symbol ? { symbol } : {}),
    ...(exchangeCode ? { exchangeCode } : {}),
    ...(exchange ? { exchange } : {}),
    ...(currency ? { currency } : {}),
    ...(interval ? { interval } : {}),
  };
}
