import type { MarketRegion, NewsArticle, NewsFeedPayload } from '../../../shared/types.ts';
import type { NewsProvider, NewsProviderStatus } from './types.ts';

const DEMO_NEWS_ARTICLES: NewsArticle[] = [
  {
    id: 'news-brvm-1',
    title: 'BRVM : le secteur des télécommunications soutient la tendance de l’indice Composite',
    summary:
      'Illustration pédagogique sur la résilience des revenus data en zone UEMOA pour les valeurs télécoms cotées à Abidjan.',
    source: 'Synthèse Démo Greens — UEMOA (Fictif)',
    publishedAt: '2026-12-04T08:15:00Z',
    url: 'https://demo.greens.local/articles/brvm-telecoms-demo',
    region: 'BRVM',
    relatedSymbols: ['BRVM-C', 'SNTS.BRVM', 'ORAC.BRVM'],
    sentimentTag: 'Positif',
    isDemo: true,
  },
  {
    id: 'news-ngx-1',
    title: 'Nigeria : suivi pédagogique des ratios prudentiels des banques cotées sur la NGX',
    summary:
      'Exemple synthétique de l’impact des rendements obligataires domestiques et des exigences de capitalisation sur les banques nigérianes.',
    source: 'Bulletin Pédagogique Démo — Nigeria (Fictif)',
    publishedAt: '2026-12-04T07:30:00Z',
    url: 'https://demo.greens.local/articles/ngx-banques-demo',
    region: 'NGX',
    relatedSymbols: ['NGX-ASI', 'ZENITHBANK.NGX'],
    sentimentTag: 'Neutre',
    isDemo: true,
  },
  {
    id: 'news-jse-1',
    title: 'JSE Johannesburg : simulation d’impact des métaux précieux sur le Top 40',
    summary:
      'Note de démonstration illustrant la sensibilité des valeurs minières et financières sud-africaines au cours de l’or et au rand.',
    source: 'Synthèse Démo Greens — Afrique australe (Fictif)',
    publishedAt: '2026-12-04T06:45:00Z',
    url: 'https://demo.greens.local/articles/jse-top40-demo',
    region: 'JSE',
    relatedSymbols: ['JTOPI', 'NPN.JSE', 'SBK.JSE'],
    sentimentTag: 'Positif',
    isDemo: true,
  },
  {
    id: 'news-global-1',
    title: 'Marchés mondiaux : scénario macro illustratif autour des décisions de taux directeurs',
    summary:
      'Contenu éducatif montrant comment les anticipations d’inflation influencent la valorisation des grands indices américains et européens.',
    source: 'Note Macro Démo Greens — Global (Fictif)',
    publishedAt: '2026-12-04T05:50:00Z',
    url: 'https://demo.greens.local/articles/global-macro-demo',
    region: 'GLOBAL',
    relatedSymbols: ['SPX', 'PX1', 'SX5E'],
    sentimentTag: 'Prudent',
    isDemo: true,
  },
  {
    id: 'news-brvm-2',
    title: 'UEMOA : illustration du mécanisme d’ancrage EUR/FCFA et du marché obligataire',
    summary:
      'Fiche pédagogique décrivant la stabilité de la parité fixe FCFA/Euro (655,957 XOF) et ses effets sur la visibilité des émetteurs régionaux.',
    source: 'Synthèse Démo Greens — UEMOA (Fictif)',
    publishedAt: '2026-12-03T16:20:00Z',
    url: 'https://demo.greens.local/articles/uemoa-fcfa-demo',
    region: 'BRVM',
    relatedSymbols: ['USDXOF', 'ECOC.BRVM', 'PALC.BRVM'],
    sentimentTag: 'Neutre',
    isDemo: true,
  },
  {
    id: 'news-ngx-2',
    title: 'NGX : sensibilité illustrative des marges télécoms aux coûts énergétiques et au NGN',
    summary:
      'Scénario pédagogique soulignant le poids des charges opérationnelles et du risque de change sur les opérateurs cotés à Lagos.',
    source: 'Bulletin Pédagogique Démo — Nigeria (Fictif)',
    publishedAt: '2026-12-03T14:10:00Z',
    url: 'https://demo.greens.local/articles/ngx-telecoms-demo',
    region: 'NGX',
    relatedSymbols: ['MTNN.NGX', 'DANGCEM.NGX'],
    sentimentTag: 'Prudent',
    isDemo: true,
  },
  {
    id: 'news-global-2',
    title: 'Matières premières : exercice comparatif entre or refuge et volatilité du pétrole Brent',
    summary:
      'Exemple statique utilisé pour tester la détection de signaux macroéconomiques divergents entre métaux précieux et énergie.',
    source: 'Note Macro Démo Greens — Global (Fictif)',
    publishedAt: '2026-12-03T11:40:00Z',
    url: 'https://demo.greens.local/articles/global-commodities-demo',
    region: 'GLOBAL',
    relatedSymbols: ['XAUUSD', 'BRENT'],
    sentimentTag: 'Neutre',
    isDemo: true,
  },
];

export class DemoNewsProvider implements NewsProvider {
  readonly id = 'demo-news';
  readonly name = 'Flux Actualités Démo Greens';
  readonly isDemo = true;

  getStatus(): NewsProviderStatus {
    return {
      id: this.id,
      name: this.name,
      configured: true,
      isDemo: true,
      message:
        'Mode démonstration actif : synthèses fictives à vocation pédagogique (aucun média réel imité).',
    };
  }

  async getHeadlines(region: MarketRegion | 'ALL' = 'ALL'): Promise<NewsFeedPayload> {
    const filtered =
      region === 'ALL'
        ? DEMO_NEWS_ARTICLES
        : DEMO_NEWS_ARTICLES.filter((a) => a.region === region);
    const nowIso = new Date().toISOString();

    return {
      mode: 'demo',
      providerName: this.name,
      isDemo: true,
      freshnessStatus: 'DEMO',
      fetchedAt: nowIso,
      notice:
        'Articles fictifs de démonstration statique (https://demo.greens.local). Connectez NEWS_API_KEY côté serveur pour recevoir un flux différé 12h via GNews.',
      licenseNotice: 'Contenu pédagogique fictif GREENS — aucune dépêche média réelle.',
      generatedAt: nowIso,
      articles: filtered,
    };
  }
}
