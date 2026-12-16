import assert from 'node:assert/strict';
import test from 'node:test';
import { DemoNewsProvider } from '../src/server/providers/news/demoNewsProvider.ts';
import { LiveNewsProvider } from '../src/server/providers/news/liveNewsProvider.ts';

test('DemoNewsProvider filtre par région et préserve URL, éditeur, date et indicateur démo', async () => {
  const provider = new DemoNewsProvider();
  const brvm = await provider.getHeadlines('BRVM');
  assert.equal(brvm.isDemo, true);
  assert.ok(brvm.articles.length > 0);
  for (const art of brvm.articles) {
    assert.equal(art.region, 'BRVM');
    assert.equal(art.isDemo, true);
    assert.ok(art.source.length > 0);
    assert.ok(art.publishedAt !== null && art.publishedAt.length > 0);
    assert.ok(art.url.startsWith('https://demo.greens.local/'));
    assert.ok(!/reuters|ecofin|bloomberg|financial\s*afrik/i.test(art.source));
  }
});

test('LiveNewsProvider échoue sans repli démo silencieux lorsque NEWS_API_KEY est absente', async () => {
  const prevKey = process.env.NEWS_API_KEY;
  delete process.env.NEWS_API_KEY;
  try {
    const provider = new LiveNewsProvider();
    assert.equal(provider.getStatus().configured, false);
    await assert.rejects(
      () => provider.getHeadlines('GLOBAL'),
      (err: Error & { code?: string }) =>
        err.code === 'PROVIDER_NOT_CONFIGURED' && /NEWS_API_KEY/.test(err.message)
    );
  } finally {
    if (prevKey !== undefined) process.env.NEWS_API_KEY = prevKey;
  }
});

test('LiveNewsProvider adapte les langues FR/EN par place (BRVM=fr+en, NGX/JSE=en, ALL=fr+en), déduplique et filtre les URL non sûres', async () => {
  const prevKey = process.env.NEWS_API_KEY;
  const origFetch = globalThis.fetch;
  process.env.NEWS_API_KEY = 'fake-news-key';

  try {
    const { MarketQuotaGuard } = await import('../src/server/providers/market/marketQuotaGuard.ts');
    const quotaGuard = new MarketQuotaGuard();
    const provider = new LiveNewsProvider(quotaGuard);

    // 1. HTTP 429 => RATE_LIMITED
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: 'rate limit' }), { status: 429 });

    await assert.rejects(
      () => provider.getHeadlines('BRVM'),
      (err: Error & { code?: string }) => err.code === 'RATE_LIMITED'
    );
    quotaGuard.reset();

    // 2. BRVM : interroge d'abord lang=fr, puis complète en lang=en si < 3 articles FR
    const calledUrls: string[] = [];
    globalThis.fetch = async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('lang=fr')) {
        return new Response(
          JSON.stringify({
            articles: [
              {
                title: 'Dépêche valide Abidjan',
                description: 'Résumé factuel',
                url: 'https://www.agenceecofin.com/exemple',
                publishedAt: '2026-12-04T09:00:00Z',
                source: { name: 'Agence Ecofin' },
              },
              {
                title: 'Lien javascript malveillant',
                description: 'Doit être filtré',
                url: 'javascript:alert(1)',
                publishedAt: '2026-12-04T09:00:00Z',
                source: { name: 'Inconnu' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          articles: [
            {
              title: 'WAEMU bond issuance',
              description: 'Factual summary',
              url: 'https://www.reuters.com/waemu-example',
              publishedAt: '2026-12-04T10:00:00Z',
              source: { name: 'Reuters' },
            },
            {
              // Doublon d'URL à dédupliquer
              title: 'Duplicate Abidjan',
              description: 'Duplicate',
              url: 'https://www.agenceecofin.com/exemple',
              publishedAt: '2026-12-04T08:00:00Z',
              source: { name: 'Agence Ecofin' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const brvmPayload = await provider.getHeadlines('BRVM');
    assert.ok(calledUrls.some((u) => u.includes('lang=fr')));
    assert.ok(calledUrls.some((u) => u.includes('lang=en')));
    assert.equal(brvmPayload.mode, 'live');
    assert.equal(brvmPayload.isDemo, false);
    assert.equal(brvmPayload.articles.length, 2);
    // Tri du plus récent (10h00) au plus ancien (09h00)
    assert.equal(brvmPayload.articles[0].source, 'Reuters');
    assert.equal(brvmPayload.articles[0].language, 'en');
    assert.equal(brvmPayload.articles[1].source, 'Agence Ecofin');
    assert.equal(brvmPayload.articles[1].language, 'fr');

    // 3. NGX / JSE : doit interroger en anglais (lang=en), pas lang=fr
    calledUrls.length = 0;
    const ngxPayload = await provider.getHeadlines('NGX');
    assert.equal(calledUrls.length, 1);
    assert.ok(calledUrls[0].includes('lang=en'));
    assert.equal(ngxPayload.articles[0].region, 'NGX');
    assert.equal(ngxPayload.articles[0].language, 'en');

    calledUrls.length = 0;
    const jsePayload = await provider.getHeadlines('JSE');
    assert.equal(calledUrls.length, 1);
    assert.ok(calledUrls[0].includes('lang=en'));
    assert.equal(jsePayload.articles[0].region, 'JSE');

    // 4. ALL : combine FR et EN
    calledUrls.length = 0;
    const allPayload = await provider.getHeadlines('ALL');
    assert.ok(calledUrls.some((u) => u.includes('lang=fr')));
    assert.ok(calledUrls.some((u) => u.includes('lang=en')));
    assert.equal(allPayload.articles.length, 2);

    // 5. Rédaction de la clé API si erreur réseau (sans cache préalable pour tester l'erreur directe)
    provider.clearCache();
    quotaGuard.reset();
    globalThis.fetch = async () => {
      throw new Error('network error on https://gnews.io/api/v4/search?apikey=fake-news-key');
    };
    await assert.rejects(
      () => provider.getHeadlines('BRVM'),
      (err: Error) => !err.message.includes('fake-news-key')
    );
  } finally {
    globalThis.fetch = origFetch;
    if (prevKey === undefined) delete process.env.NEWS_API_KEY;
    else process.env.NEWS_API_KEY = prevKey;
  }
});
