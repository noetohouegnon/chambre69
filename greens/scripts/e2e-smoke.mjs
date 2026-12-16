// Scénario de bout en bout sur un serveur GREENS déjà démarré.
// Usage : BASE=http://localhost:3000 E2E_USER=... E2E_PASS=... node scripts/e2e-smoke.mjs [phase]
// phase = "full" (défaut, crée l'admin si absent) | "after-restart" (vérifie la persistance)
const BASE = process.env.BASE ?? 'http://localhost:3000';
const USER = process.env.E2E_USER;
const PASS = process.env.E2E_PASS;
const phase = process.argv[2] ?? 'full';
if (!USER || !PASS) {
  console.error('E2E_USER et E2E_PASS sont requis.');
  process.exit(2);
}
let failures = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK  ' : 'ÉCHEC'} ${name}${detail ? ' — ' + detail : ''}`);
}
async function call(method, path, body, token, extraHeaders = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
}

let token;
if (phase === 'full') {
  const st = await call('GET', '/api/auth/status');
  check('statut auth sans session', st.status === 200 && st.json.authenticated === false);
  for (const [m, p] of [['GET', '/api/portfolio'], ['GET', '/api/settings'], ['GET', '/api/analyses'], ['POST', '/api/ai/analyze'], ['POST', '/api/portfolio/order'], ['PATCH', '/api/settings']]) {
    const r = await call(m, p, m === 'GET' ? undefined : {});
    check(`${m} ${p} refusé sans session`, r.status === 401, `HTTP ${r.status}`);
  }
  const forged = await call('GET', '/api/portfolio', undefined, 'eyJzdWIiOiJhZG1pbiJ9.ZmFrZQ');
  check('jeton forgé refusé', forged.status === 401);
  const cross = await call('POST', '/api/auth/login', { username: 'x', password: 'y' }, undefined, { Origin: 'https://evil.example' });
  check('origine croisée refusée', cross.status === 403, `HTTP ${cross.status}`);
  const proxied = await call('POST', '/api/auth/setup', { username: USER, password: PASS }, undefined, { 'X-Forwarded-For': '203.0.113.9' });
  check('création admin via proxy refusée', proxied.status === 403, `HTTP ${proxied.status}`);
  const inj = await call('POST', '/api/auth/login', { username: "admin' OR 1=1 --", password: 'x' });
  check('identifiant injecté rejeté', inj.status === 400 || inj.status === 401 || inj.status === 409, `HTTP ${inj.status}`);
  const setup = await call('POST', '/api/auth/setup', { username: USER, password: PASS });
  check('création du premier administrateur', setup.status === 201, `HTTP ${setup.status} ${setup.json?.error ?? ''}`);
  const again = await call('POST', '/api/auth/setup', { username: 'intrus', password: 'Autre-Pass-2026!x' });
  check('seconde création refusée (porte fermée)', again.status === 409, `HTTP ${again.status}`);
}

const bad = await call('POST', '/api/auth/login', { username: USER, password: 'mauvais-mot-de-passe' });
check('mauvais mot de passe refusé', bad.status === 401, `HTTP ${bad.status}`);
const login = await call('POST', '/api/auth/login', { username: USER, password: PASS });
check('connexion administrateur', login.status === 200 && Boolean(login.json?.token), `HTTP ${login.status}`);
token = login.json?.token;
check('identifiant renvoyé', login.json?.status?.user?.username === USER.toLowerCase());

const ov = await call('GET', '/api/markets/overview');
const ovAssets = [...(ov.json?.indices ?? []), ...(ov.json?.commoditiesAndFx ?? [])];
check('vue générale', ov.status === 200 && ovAssets.length > 0, `${ovAssets.length} actifs · ${ov.json?.notice ?? ov.json?.error}`);
check('aucun actif démo en mode réel', ovAssets.every((a) => a.isDemo === false));
check(
  'chaque actif porte source, date et type',
  ovAssets.every((a) => a.provider && a.lastUpdated && (a.freshnessStatus || a.dataType)),
);
check('aucun actif marqué temps réel', ovAssets.every((a) => !['REALTIME', 'REAL_TIME'].includes(a.freshnessStatus)));
const africa = await call('GET', '/api/markets/africa');
check('marchés africains : réponse explicite', [200, 503, 502, 424].includes(africa.status), `HTTP ${africa.status} ${(africa.json?.error ?? africa.json?.notice ?? '').slice(0, 140)}`);
const dir = await call('GET', '/api/markets/directory');
check('répertoire mondial', dir.status === 200, `${dir.json?.summary?.totalExchanges} places, ${dir.json?.instruments?.length} instruments`);
const news = await call('GET', '/api/news?region=ALL');
check('actualités réelles', news.status === 200 && (news.json?.articles?.length ?? 0) > 0, `${news.json?.articles?.length ?? 0} articles · ${news.json?.providerName ?? news.json?.error}`);
check('aucun article démo en mode réel', (news.json?.articles ?? []).every((a) => !a.isDemo));

const target = ovAssets.find((a) => a.symbol === 'SP500') ?? ovAssets.find((a) => a.symbol === 'EURUSD');
if (target) {
  const an = await call('POST', '/api/ai/analyze', { symbol: target.symbol, horizon: 'moyen_terme', focus: 'risque', mode: 'greens_only' }, token);
  const rec = an.json?.record ?? an.json;
  check(`analyse GREENS IA sans Gemini (${target.symbol})`, an.status === 200, `HTTP ${an.status} ${an.json?.error ?? ''}`);
  if (an.status === 200) {
    check('rapport : statut GREENS IA réussi', rec?.greensIa?.status === 'success', rec?.greensIa?.status);
    check('rapport : Gemini non simulé', rec?.gemini?.status !== 'success' || Boolean(process.env.GEMINI_API_KEY), rec?.gemini?.status);
  }
  const buy = await call('POST', '/api/portfolio/order', { symbol: target.symbol, side: 'ACHAT', quantity: 0.1 }, token);
  check('ordre virtuel ACHAT', buy.status === 200, `HTTP ${buy.status} ${buy.json?.error ?? ''}`);
  const sell = await call('POST', '/api/portfolio/order', { symbol: target.symbol, side: 'VENTE', quantity: 0.05 }, token);
  check('ordre virtuel VENTE partielle', sell.status === 200, `HTTP ${sell.status} ${sell.json?.error ?? ''}`);
  const over = await call('POST', '/api/portfolio/order', { symbol: target.symbol, side: 'VENTE', quantity: 999 }, token);
  check('vente au-delà de la position refusée', over.status >= 400 && over.status < 500, `HTTP ${over.status}`);
}
const pf = await call('GET', '/api/portfolio', undefined, token);
check('portefeuille lisible', pf.status === 200, `cash ${pf.json?.cashUsd} · ${pf.json?.positions?.length} position(s) · ${pf.json?.transactions?.length} transaction(s)`);
check('transactions marquées simulées', (pf.json?.transactions ?? []).every((t) => t.isSimulated !== false));

const csv = ['time,open,high,low,close,Volume'];
let p = 100;
for (let i = 0; i < 260; i++) {
  const d = new Date(Date.UTC(2025, 0, 1) + i * 86400_000).toISOString().slice(0, 10);
  const o = p;
  p = Number((p * (1 + Math.sin(i / 7) * 0.01)).toFixed(2));
  csv.push(`${d},${o},${Math.max(o, p) + 1},${Math.min(o, p) - 1},${p},${1000 + i}`);
}
const imp = await call('POST', '/api/markets/import-csv', { symbol: 'E2ECSV', name: 'Série test E2E', exchange: 'BRVM', region: 'BRVM', currency: 'XOF', fileName: 'BRVM_E2ECSV, 1D.csv', csvText: csv.join('\n') }, token);
check('import CSV OHLCV', imp.status === 200 || imp.status === 201, `HTTP ${imp.status} ${imp.json?.error ?? ''}`);
if (phase === 'full') {
  const anCsv = await call('POST', '/api/ai/analyze', { symbol: 'E2ECSV', horizon: 'court_terme', focus: 'technique', mode: 'greens_only' }, token);
  check('analyse GREENS IA sur série CSV importée', anCsv.status === 200, `HTTP ${anCsv.status} ${anCsv.json?.error ?? ''}`);
  const bt = await call('POST', '/api/analytics/backtest', { symbol: 'E2ECSV', strategy: 'sma_crossover' }, token);
  check('backtest sur série CSV', bt.status === 200 || bt.status === 422, `HTTP ${bt.status} ${bt.json?.error ?? ''}`);
}
const hist = await call('GET', '/api/analyses', undefined, token);
check('historique des analyses persistant', hist.status === 200 && (hist.json?.analyses?.length ?? hist.json?.items?.length ?? 0) > 0, `${hist.json?.analyses?.length ?? hist.json?.items?.length ?? 0} analyse(s)`);

console.log(`\nRésultat : ${results.length - failures}/${results.length} vérifications réussies.`);
process.exit(failures ? 1 : 0);
