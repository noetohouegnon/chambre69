import crypto from 'node:crypto';
import type {
  MarketRegion,
  NewsArticle,
  NewsCategory,
  NewsFeedPayload,
  NewsImportanceLevel,
  NewsSourceStatusItem,
  NewsVerificationStatus,
} from '../../../shared/types.ts';

interface RssFeedConfig {
  id: string;
  name: string;
  url: string;
  language: 'fr' | 'en';
  defaultRegion: MarketRegion;
  verificationStatus: NewsVerificationStatus;
  defaultCategory: NewsCategory;
  defaultCountry?: string;
}

/**
 * Liste fixe (SSRF-safe) de 10 flux RSS/RDF publics vérifiés HTTP 200 à 0 FCFA sans clé API.
 */
export const PUBLIC_RSS_FEEDS: RssFeedConfig[] = [
  {
    id: 'ecb_press',
    name: 'Banque Centrale Européenne (BCE)',
    url: 'https://www.ecb.europa.eu/rss/press.html',
    language: 'en',
    defaultRegion: 'GLOBAL',
    verificationStatus: 'official_source',
    defaultCategory: 'central_banks',
    defaultCountry: 'Zone Euro',
  },
  {
    id: 'fed_press',
    name: 'Federal Reserve (US)',
    url: 'https://www.federalreserve.gov/feeds/press_all.xml',
    language: 'en',
    defaultRegion: 'GLOBAL',
    verificationStatus: 'official_source',
    defaultCategory: 'central_banks',
    defaultCountry: 'États-Unis',
  },
  {
    id: 'france24_eco',
    name: 'France 24 Éco-Tech',
    url: 'https://www.france24.com/fr/eco-tech/rss',
    language: 'fr',
    defaultRegion: 'GLOBAL',
    verificationStatus: 'verified_rss',
    defaultCategory: 'global_markets',
    defaultCountry: 'International',
  },
  {
    id: 'france24_afrique',
    name: 'France 24 Afrique',
    url: 'https://www.france24.com/fr/afrique/rss',
    language: 'fr',
    defaultRegion: 'BRVM',
    verificationStatus: 'verified_rss',
    defaultCategory: 'african_markets',
    defaultCountry: 'Afrique',
  },
  {
    id: 'bbc_business',
    name: 'BBC Business',
    url: 'https://feeds.bbci.co.uk/news/business/rss.xml',
    language: 'en',
    defaultRegion: 'GLOBAL',
    verificationStatus: 'verified_rss',
    defaultCategory: 'global_markets',
    defaultCountry: 'Royaume-Uni / Monde',
  },
  {
    id: 'bbc_africa',
    name: 'BBC Africa',
    url: 'https://feeds.bbci.co.uk/news/world/africa/rss.xml',
    language: 'en',
    defaultRegion: 'NGX',
    verificationStatus: 'verified_rss',
    defaultCategory: 'african_markets',
    defaultCountry: 'Afrique',
  },
  {
    id: 'allafrica_biz',
    name: 'AllAfrica Business',
    url: 'https://allafrica.com/tools/headlines/rdf/business/headlines.rdf',
    language: 'en',
    defaultRegion: 'NGX',
    verificationStatus: 'verified_rss',
    defaultCategory: 'african_markets',
    defaultCountry: 'Afrique',
  },
  {
    id: 'cnbc_world',
    name: 'CNBC World Markets',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362',
    language: 'en',
    defaultRegion: 'GLOBAL',
    verificationStatus: 'verified_rss',
    defaultCategory: 'global_markets',
    defaultCountry: 'Monde',
  },
  {
    id: 'cnbc_finance',
    name: 'CNBC Finance',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664',
    language: 'en',
    defaultRegion: 'GLOBAL',
    verificationStatus: 'verified_rss',
    defaultCategory: 'global_markets',
    defaultCountry: 'États-Unis',
  },
  {
    id: 'cnbc_earnings',
    name: 'CNBC Earnings',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839135',
    language: 'en',
    defaultRegion: 'GLOBAL',
    verificationStatus: 'verified_rss',
    defaultCategory: 'earnings_results',
    defaultCountry: 'États-Unis',
  },
];

interface EntityRule {
  symbol: string;
  companyName: string;
  market: string;
  country: string;
  region: MarketRegion;
  patterns: RegExp[];
}

const ENTITY_RULES: EntityRule[] = [
  { symbol: 'AAPL', companyName: 'Apple Inc.', market: 'NASDAQ', country: 'États-Unis', region: 'GLOBAL', patterns: [/\bapple\b/i, /\baapl\b/i] },
  { symbol: 'MSFT', companyName: 'Microsoft', market: 'NASDAQ', country: 'États-Unis', region: 'GLOBAL', patterns: [/\bmicrosoft\b/i, /\bmsft\b/i] },
  { symbol: 'NVDA', companyName: 'NVIDIA', market: 'NASDAQ', country: 'États-Unis', region: 'GLOBAL', patterns: [/\bnvidia\b/i, /\bnvda\b/i] },
  { symbol: 'AMZN', companyName: 'Amazon', market: 'NASDAQ', country: 'États-Unis', region: 'GLOBAL', patterns: [/\bamazon\b/i, /\bamzn\b/i] },
  { symbol: 'GOOGL', companyName: 'Alphabet / Google', market: 'NASDAQ', country: 'États-Unis', region: 'GLOBAL', patterns: [/\balphabet\b/i, /\bgoogle\b/i, /\bgoogl\b/i] },
  { symbol: 'META', companyName: 'Meta Platforms', market: 'NASDAQ', country: 'États-Unis', region: 'GLOBAL', patterns: [/\bmeta platforms\b/i, /\bfacebook\b/i] },
  { symbol: 'TSLA', companyName: 'Tesla', market: 'NASDAQ', country: 'États-Unis', region: 'GLOBAL', patterns: [/\btesla\b/i, /\btsla\b/i] },
  { symbol: 'JPM', companyName: 'JPMorgan Chase', market: 'NYSE', country: 'États-Unis', region: 'GLOBAL', patterns: [/\bjpmorgan\b/i, /\bjp morgan\b/i] },
  { symbol: 'XOM', companyName: 'ExxonMobil', market: 'NYSE', country: 'États-Unis', region: 'GLOBAL', patterns: [/\bexxon\b/i] },
  { symbol: 'SNTS.BRVM', companyName: 'Sonatel', market: 'BRVM', country: 'Sénégal / UEMOA', region: 'BRVM', patterns: [/\bsonatel\b/i, /\bsnts\b/i] },
  { symbol: 'ONTBF.BRVM', companyName: 'ONATEL BF', market: 'BRVM', country: 'Burkina Faso', region: 'BRVM', patterns: [/\bonatel\b/i] },
  { symbol: 'SGBC.BRVM', companyName: 'Société Générale CI', market: 'BRVM', country: 'Côte d’Ivoire', region: 'BRVM', patterns: [/\bsgci\b/i, /soci[eé]t[eé] g[eé]n[eé]rale c[oô]te/i] },
  { symbol: 'ETIT.BRVM', companyName: 'Ecobank (ETI)', market: 'BRVM', country: 'UEMOA / Togo', region: 'BRVM', patterns: [/\becobank\b/i, /\betit\b/i] },
  { symbol: 'DANGCEM.NGX', companyName: 'Dangote Cement', market: 'NGX', country: 'Nigeria', region: 'NGX', patterns: [/\bdangote\b/i] },
  { symbol: 'MTNN.NGX', companyName: 'MTN Nigeria', market: 'NGX', country: 'Nigeria', region: 'NGX', patterns: [/\bmtn nigeria\b/i, /\bmtnn\b/i] },
  { symbol: 'GTCO.NGX', companyName: 'Guaranty Trust (GTCO)', market: 'NGX', country: 'Nigeria', region: 'NGX', patterns: [/\bgtco\b/i, /\bguaranty trust\b/i] },
  { symbol: 'ZENITHBANK.NGX', companyName: 'Zenith Bank', market: 'NGX', country: 'Nigeria', region: 'NGX', patterns: [/\bzenith bank\b/i] },
  { symbol: 'NPN.JSE', companyName: 'Naspers', market: 'JSE', country: 'Afrique du Sud', region: 'JSE', patterns: [/\bnaspers\b/i, /\bprosus\b/i] },
  { symbol: 'SBK.JSE', companyName: 'Standard Bank', market: 'JSE', country: 'Afrique du Sud', region: 'JSE', patterns: [/\bstandard bank\b/i] },
  { symbol: 'FSR.JSE', companyName: 'FirstRand', market: 'JSE', country: 'Afrique du Sud', region: 'JSE', patterns: [/\bfirstrand\b/i] },
  { symbol: 'EURUSD', companyName: 'EUR / USD', market: 'ECB FX', country: 'Zone Euro / US', region: 'GLOBAL', patterns: [/\beuro\b.*\bdollar\b/i, /\beur\/usd\b/i, /\becb\b/i, /\bbce\b/i] },
  { symbol: 'USDNGN', companyName: 'USD / NGN', market: 'NGX / FX', country: 'Nigeria', region: 'NGX', patterns: [/\bnaira\b/i, /\bngn\b/i, /\bcentral bank of nigeria\b/i] },
  { symbol: 'USDZAR', companyName: 'USD / ZAR', market: 'JSE / FX', country: 'Afrique du Sud', region: 'JSE', patterns: [/\brand\b/i, /\bsouth africa\b/i, /\bsarb\b/i, /\bafrique du sud\b/i] },
  { symbol: 'USDXOF', companyName: 'USD / XOF (FCFA)', market: 'BRVM / UEMOA', country: 'Zone UEMOA', region: 'BRVM', patterns: [/\bfranc cfa\b/i, /\bfcfa\b/i, /\bbceao\b/i, /\buemoa\b/i, /\bbrvm\b/i] },
];

const CATEGORY_RULES: Array<{ category: NewsCategory; patterns: RegExp[] }> = [
  { category: 'profit_warnings', patterns: [/profit warning/i, /avertissement sur r[eé]sultat/i, /cuts? (?:full[- ]year |)guidance/i, /misses? (?:estimates|expectations)/i] },
  { category: 'earnings_results', patterns: [/\bearnings\b/i, /r[eé]sultats? (?:trimestriels?|annuels?|semestriels?)/i, /\bquarterly (?:profit|revenue|loss)/i, /\bb[eé]n[eé]fice net\b/i, /\bchiffre d['’]affaires\b/i, /\beps\b/i] },
  { category: 'periodic_reports', patterns: [/annual report/i, /rapport annuel/i, /10-k/i, /10-q/i, /quarterly report/i, /rapport financier/i] },
  { category: 'dividends', patterns: [/\bdividend/i, /dividende/i, /buyback/i, /rachat d['’]actions/i] },
  { category: 'mergers_acquisitions', patterns: [/\bacquir(?:e|es|ed|ing)\b/i, /\bacquisition\b/i, /\bmerger\b/i, /\bfusion\b/i, /\btakeover\b/i, /\bopa\b/i, /\bbuyout\b/i] },
  { category: 'leadership_changes', patterns: [/\bceo\b/i, /\bcfo\b/i, /steps down/i, /d[eé]mission/i, /directeur g[eé]n[eé]ral/i, /appoints new/i] },
  { category: 'capital_raises', patterns: [/\bipo\b/i, /augmentation de capital/i, /bond issue/i, /emprunt obligataire/i, /raises \$/i, /lev[eé]e de fonds/i] },
  { category: 'regulatory_decisions', patterns: [/\bsec\b/i, /\bantitrust\b/i, /regulat(?:or|ory|ion)/i, /sanction/i, /amende/i, /\bfine[sd]?\b/i, /amf/i, /crepmf/i] },
  { category: 'central_banks', patterns: [/\bfederal reserve\b/i, /\bfed\b/i, /\becb\b/i, /\bbce\b/i, /\bbceao\b/i, /\bbank of england\b/i, /central bank/i, /banque centrale/i, /monetary policy/i, /taux directeur/i] },
  { category: 'inflation_rates', patterns: [/\binflation\b/i, /\bcpi\b/i, /interest rate/i, /taux d['’]int[eé]r[eê]t/i, /treasury yield/i, /bond yield/i] },
  { category: 'economic_calendar', patterns: [/\bgdp\b/i, /\bpib\b/i, /jobs report/i, /payrolls/i, /unemployment/i, /ch[oô]mage/i, /\bpmi\b/i] },
  { category: 'earnings_calendar', patterns: [/ahead of earnings/i, /earnings week/i, /set to report/i, /publiera ses r[eé]sultats/i] },
  { category: 'valuation_events', patterns: [/\bdowngrade/i, /\bupgrade\b/i, /price target/i, /objectif de cours/i, /valuation/i, /valorisation/i, /credit rating/i, /moody'?s|fitch|s&p/i] },
  { category: 'african_markets', patterns: [/\bafrica\b/i, /\bafrique\b/i, /\bbrvm\b/i, /\bngx\b/i, /\bjse\b/i, /\bnigeria\b/i, /\bs[eé]n[eé]gal\b/i, /c[oô]te d['’]ivoire/i, /\bkenya\b/i, /\bghana\b/i, /\bmaroc\b/i, /south africa/i, /\begypt/i] },
  { category: 'company_news', patterns: [/\bcorp\b/i, /\binc\b/i, /\bshares\b/i, /\bstock\b/i, /\bentreprise\b/i, /\bgroupe\b/i] },
  { category: 'global_markets', patterns: [/\bmarket/i, /\bbourse\b/i, /\bwall street\b/i, /\bs&p 500\b/i, /\bnasdaq\b/i, /\bcac 40\b/i, /\bftse\b/i] },
];

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function stripTags(input: string): string {
  return decodeHtmlEntities(input)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractTag(block: string, tagName: string): string | null {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  return m ? m[1].trim() : null;
}

function extractAtomLink(block: string): string | null {
  const m = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i);
  return m ? decodeHtmlEntities(m[1].trim()) : null;
}

export function parseRssXmlItems(
  xml: string,
  maxItems = 25
): Array<{ title: string; summary: string; url: string; publishedAt: string | null }> {
  const items: Array<{ title: string; summary: string; url: string; publishedAt: string | null }> = [];
  const itemMatches = xml.match(/<(?:item|entry)(?:\s[^>]*)?>[\s\S]*?<\/(?:item|entry)>/gi) ?? [];

  for (const block of itemMatches) {
    if (items.length >= maxItems) break;
    const rawTitle = extractTag(block, 'title');
    const title = rawTitle ? stripTags(rawTitle) : '';
    if (!title || title.length < 4) continue;

    const rawLink = extractTag(block, 'link') ?? extractAtomLink(block) ?? extractTag(block, 'guid');
    const url = rawLink ? decodeHtmlEntities(rawLink).trim() : '';
    if (!url || !isSafeHttpUrl(url)) continue;

    const rawDesc =
      extractTag(block, 'description') ??
      extractTag(block, 'summary') ??
      extractTag(block, 'content') ??
      '';
    const summary = stripTags(rawDesc).slice(0, 420) || title;

    const rawDate =
      extractTag(block, 'pubDate') ??
      extractTag(block, 'dc:date') ??
      extractTag(block, 'published') ??
      extractTag(block, 'updated');
    let publishedAt: string | null = null;
    if (rawDate) {
      const parsedMs = Date.parse(decodeHtmlEntities(rawDate).trim());
      if (Number.isFinite(parsedMs)) {
        publishedAt = new Date(parsedMs).toISOString();
      }
    }

    items.push({ title: title.slice(0, 260), summary, url, publishedAt });
  }
  return items;
}

function classifyArticle(
  title: string,
  summary: string,
  feed: RssFeedConfig
): {
  categories: NewsCategory[];
  primaryCategory: NewsCategory;
  region: MarketRegion;
  relatedSymbols: string[];
  companyName: string | null;
  primarySymbol: string | null;
  market: string | null;
  country: string | null;
  importance: NewsImportanceLevel;
  sentimentTag: NewsArticle['sentimentTag'];
} {
  const haystack = `${title} ${summary}`;
  const categories: NewsCategory[] = [];
  for (const rule of CATEGORY_RULES) {
    if (rule.patterns.some((p) => p.test(haystack))) {
      categories.push(rule.category);
    }
  }
  if (categories.length === 0) {
    categories.push(feed.defaultCategory);
  }
  const primaryCategory = categories[0];

  const matchedEntities: EntityRule[] = [];
  for (const ent of ENTITY_RULES) {
    if (ent.patterns.some((p) => p.test(haystack))) {
      matchedEntities.push(ent);
    }
  }

  const primary = matchedEntities[0] ?? null;
  const relatedSymbols = Array.from(new Set(matchedEntities.map((e) => e.symbol)));

  let region: MarketRegion = primary?.region ?? feed.defaultRegion;
  if (/\bnigeria\b|\bngx\b|\blagos\b|\bnaira\b/i.test(haystack)) region = 'NGX';
  else if (/\bsouth africa\b|\bafrique du sud\b|\bjse\b|\bjohannesburg\b|\brand\b/i.test(haystack)) region = 'JSE';
  else if (/\bbrvm\b|\babidjan\b|\buemoa\b|\bbceao\b|\bs[eé]n[eé]gal\b|c[oô]te d['’]ivoire|\bfcfa\b/i.test(haystack)) {
    region = 'BRVM';
  }

  let importance: NewsImportanceLevel = 'Modérée';
  if (
    primaryCategory === 'profit_warnings' ||
    (primaryCategory === 'central_banks' && /rate decision|rate cut|rate hike|décision de taux|key ecb interest/i.test(haystack)) ||
    /bankruptcy|faillite|crash|default|défaut/i.test(haystack)
  ) {
    importance = 'Critique';
  } else if (
    primaryCategory === 'earnings_results' ||
    primaryCategory === 'mergers_acquisitions' ||
    primaryCategory === 'regulatory_decisions' ||
    primaryCategory === 'capital_raises' ||
    feed.verificationStatus === 'official_source'
  ) {
    importance = 'Élevée';
  } else if (!primary && (primaryCategory === 'global_markets' || primaryCategory === 'african_markets')) {
    importance = 'Faible';
  }

  let sentimentTag: NewsArticle['sentimentTag'] = 'Non évalué';
  if (/\b(?:beats|surges|rallies|record profit|hausse|rebond|croissance solide|upgrade)\b/i.test(haystack)) {
    sentimentTag = 'Positif';
  } else if (/\b(?:misses|plunges|falls|warning|loss|baisse|chute|recul|sanction|downgrade|recession|récession)\b/i.test(haystack)) {
    sentimentTag = 'Prudent';
  } else if (primaryCategory === 'central_banks' || primaryCategory === 'periodic_reports') {
    sentimentTag = 'Neutre';
  }

  return {
    categories: Array.from(new Set(categories)).slice(0, 4),
    primaryCategory,
    region,
    relatedSymbols,
    companyName: primary?.companyName ?? null,
    primarySymbol: primary?.symbol ?? null,
    market: primary?.market ?? (region !== 'GLOBAL' ? region : 'Marchés mondiaux'),
    country: primary?.country ?? feed.defaultCountry ?? null,
    importance,
    sentimentTag,
  };
}

function normalizeFingerprint(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 90);
}

const CACHE_TTL_MS = 10 * 60 * 1000;

export class PublicRssNewsProvider {
  private readonly feeds: RssFeedConfig[];
  private cache: {
    expiresAtMs: number;
    fetchedAt: string;
    articles: NewsArticle[];
    sourcesStatus: NewsSourceStatusItem[];
  } | null = null;

  constructor(feeds: RssFeedConfig[] = PUBLIC_RSS_FEEDS) {
    this.feeds = feeds;
  }

  clearCache(): void {
    this.cache = null;
  }

  private async fetchSingleFeed(
    feed: RssFeedConfig,
    fetchedAt: string,
    fetchImpl: typeof fetch
  ): Promise<{ articles: NewsArticle[]; status: NewsSourceStatusItem }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetchImpl(feed.url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'GreensPlatform/1.0 (RSS Reader)',
          Accept: 'application/rss+xml,application/atom+xml,application/xml,text/xml,*/*',
        },
      });
      if (!res.ok) {
        return {
          articles: [],
          status: {
            id: feed.id,
            name: feed.name,
            language: feed.language,
            status: 'error',
            articlesCount: 0,
            fetchedAt,
            error: `HTTP ${res.status}`,
          },
        };
      }
      const xml = await res.text();
      const rawItems = parseRssXmlItems(xml, 20);
      const articles: NewsArticle[] = rawItems.map((item) => {
        const meta = classifyArticle(item.title, item.summary, feed);
        const id = `rss-${feed.id}-${crypto.createHash('sha1').update(item.url).digest('hex').slice(0, 12)}`;
        return {
          id,
          title: item.title,
          summary: item.summary,
          source: feed.name,
          publishedAt: item.publishedAt,
          fetchedAt,
          url: item.url,
          region: meta.region,
          relatedSymbols: meta.relatedSymbols,
          sentimentTag: meta.sentimentTag,
          language: feed.language,
          isDemo: false,
          category: meta.primaryCategory,
          categories: meta.categories,
          companyName: meta.companyName,
          primarySymbol: meta.primarySymbol,
          market: meta.market,
          country: meta.country,
          verificationStatus: feed.verificationStatus,
          importance: meta.importance,
        };
      });
      return {
        articles,
        status: {
          id: feed.id,
          name: feed.name,
          language: feed.language,
          status: 'ok',
          articlesCount: articles.length,
          fetchedAt,
        },
      };
    } catch (err: unknown) {
      return {
        articles: [],
        status: {
          id: feed.id,
          name: feed.name,
          language: feed.language,
          status: 'error',
          articlesCount: 0,
          fetchedAt,
          error: err instanceof Error && err.name === 'AbortError' ? 'Timeout' : 'Erreur réseau',
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async getNews(
    options: {
      region?: MarketRegion | 'ALL';
      bypassCache?: boolean;
      fetchImpl?: typeof fetch;
    } = {}
  ): Promise<NewsFeedPayload> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const region = options.region ?? 'ALL';
    const fetchImpl = options.fetchImpl ?? fetch;

    let allArticles: NewsArticle[];
    let sourcesStatus: NewsSourceStatusItem[];
    let fetchedAt = nowIso;
    let fromCache = false;

    if (!options.bypassCache && this.cache && this.cache.expiresAtMs > nowMs) {
      allArticles = this.cache.articles;
      sourcesStatus = this.cache.sourcesStatus.map((s) =>
        s.status === 'ok' ? { ...s, status: 'cached' } : s
      );
      fetchedAt = this.cache.fetchedAt;
      fromCache = true;
    } else {
      const results = await Promise.all(
        this.feeds.map((feed) => this.fetchSingleFeed(feed, nowIso, fetchImpl))
      );
      sourcesStatus = results.map((r) => r.status);
      const seenUrls = new Set<string>();
      const seenTitles = new Set<string>();
      const deduped: NewsArticle[] = [];

      for (const r of results) {
        for (const art of r.articles) {
          const urlKey = art.url.split('#')[0].replace(/\/$/, '').toLowerCase();
          const titleKey = normalizeFingerprint(art.title);
          if (seenUrls.has(urlKey) || (titleKey.length > 15 && seenTitles.has(titleKey))) continue;
          seenUrls.add(urlKey);
          if (titleKey.length > 15) seenTitles.add(titleKey);
          deduped.push(art);
        }
      }

      deduped.sort((a, b) => {
        const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
        const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
        return tb - ta;
      });

      allArticles = deduped.slice(0, 120);
      if (allArticles.length > 0) {
        this.cache = {
          expiresAtMs: nowMs + CACHE_TTL_MS,
          fetchedAt: nowIso,
          articles: allArticles,
          sourcesStatus,
        };
      }
    }

    const filtered =
      region === 'ALL' ? allArticles : allArticles.filter((a) => a.region === region);
    const okSources = sourcesStatus.filter((s) => s.status === 'ok' || s.status === 'cached').length;

    return {
      mode: 'live',
      providerName: `Flux RSS/RDF publics vérifiés (${okSources}/${this.feeds.length} sources)`,
      isDemo: false,
      notice:
        okSources > 0
          ? `Veille réelle gratuite (0 FCFA) agrégeant ${okSources} flux officiels/presse (BCE, Fed, France 24, BBC, AllAfrica, CNBC).`
          : 'Aucun flux RSS public joignable actuellement (vérifiez la connectivité réseau).',
      generatedAt: nowIso,
      fetchedAt,
      cacheAgeSeconds: fromCache ? Math.round((nowMs - Date.parse(fetchedAt)) / 1000) : 0,
      freshnessStatus: fromCache ? 'CACHED' : okSources > 0 ? 'DELAYED' : 'UNAVAILABLE',
      licenseNotice:
        'Titres, extraits et liens vers les éditeurs originaux uniquement (aucun contournement de paywall).',
      isStale: okSources === 0,
      ...(okSources === 0 ? { staleReason: 'Toutes les sources RSS ont échoué sur ce cycle.' } : {}),
      sourcesStatus,
      articles: filtered,
    };
  }
}

export const defaultPublicRssNewsProvider = new PublicRssNewsProvider();
