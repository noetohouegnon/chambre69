import type {
  AfricanMarketsPayload,
  MarketAsset,
  MarketOverviewPayload,
  ProviderCoverageInfo,
} from '../../../shared/types.ts';
import { BrvmMarketAdapter } from './brvmAdapter.ts';
import { GlobalMarketAdapter } from './globalAdapter.ts';
import { JseMarketAdapter } from './jseAdapter.ts';
import { defaultMarketQuotaGuard } from './marketQuotaGuard.ts';
import { NgxMarketAdapter } from './ngxAdapter.ts';
import { TwelveDataAdapter } from './twelveDataAdapter.ts';
import type { MarketDataProvider, MarketProviderStatus } from './types.ts';

/**
 * Orchestrateur multi-places à budget 0 FCFA.
 * - Global : Alpha Vantage TIME_SERIES_DAILY (fin de séance / EOD uniquement, jamais prétendu temps réel).
 * - Twelve Data Basic : documenté mais strictement restreint (non-display) en affichage public gratuit.
 * - BRVM / NGX / JSE : marqués explicitement non connectés sans licence officielle.
 */
export class LiveMarketProvider implements MarketDataProvider {
  readonly id = 'live-market';
  readonly name = 'Fournisseur Marchés Financiers (Fin de séance / Différé)';
  readonly isDemo = false;

  private readonly globalAdapter = new GlobalMarketAdapter();
  private readonly twelveDataAdapter = new TwelveDataAdapter();
  private readonly brvmAdapter = new BrvmMarketAdapter();
  private readonly ngxAdapter = new NgxMarketAdapter();
  private readonly jseAdapter = new JseMarketAdapter();

  private getApiKey(): string | undefined {
    const key = process.env.MARKET_DATA_API_KEY?.trim();
    return key && key.length > 0 ? key : undefined;
  }

  getStatus(): MarketProviderStatus {
    const configured = Boolean(this.getApiKey());
    const quota = defaultMarketQuotaGuard.getProviderInfo('alpha_vantage');
    return {
      id: this.id,
      name: this.name,
      configured,
      isDemo: false,
      message: configured
        ? `Clé serveur MARKET_DATA_API_KEY détectée : séries fin de séance Alpha Vantage TIME_SERIES_DAILY sur SPY, QQQ, DIA (non temps réel ; quota restant ${quota.remainingDaily}/${quota.safetyDailyLimit} req/j). BRVM/NGX/JSE non connectés.`
        : 'MARKET_DATA_API_KEY absente sur le serveur. Aucun flux marché externe actif (Global, BRVM, NGX et JSE non connectés).',
    };
  }

  getExchangeCoverages(): ProviderCoverageInfo[] {
    return [
      this.globalAdapter.getCoverage('live'),
      this.brvmAdapter.getCoverage('live'),
      this.ngxAdapter.getCoverage('live'),
      this.jseAdapter.getCoverage('live'),
    ];
  }

  getTwelveDataCoverage(): ProviderCoverageInfo {
    return this.twelveDataAdapter.getCoverage();
  }

  private assertConfigured(): string {
    const key = this.getApiKey();
    if (!key) {
      const err = new Error(
        'Fournisseur de marché réel non configuré : MARKET_DATA_API_KEY est absente côté serveur.'
      );
      (err as Error & { code?: string }).code = 'PROVIDER_NOT_CONFIGURED';
      throw err;
    }
    return key;
  }

  async getGlobalOverview(cacheTtlSeconds = 60): Promise<MarketOverviewPayload> {
    const apiKey = this.assertConfigured();
    const indices = await this.globalAdapter.fetchLiveAssets(apiKey, cacheTtlSeconds);
    const coverage = this.globalAdapter.getCoverage('live');
    const cacheInfo = this.globalAdapter.getCacheInfo();
    const isStale = indices.some((asset) => asset.isStale);
    const staleReason = indices.find((asset) => asset.staleReason)?.staleReason;
    const isCached = !isStale && indices.some((asset) => asset.freshnessStatus === 'CACHED');

    return {
      mode: 'live',
      providerName: this.name,
      isDemo: false,
      freshnessStatus: isStale || isCached ? 'CACHED' : 'END_OF_DAY',
      fetchedAt: cacheInfo.fetchedAt ?? indices[0]?.fetchedAt ?? new Date().toISOString(),
      ...(cacheInfo.cacheAgeSeconds !== null ? { cacheAgeSeconds: cacheInfo.cacheAgeSeconds } : {}),
      quotaSummary: defaultMarketQuotaGuard.getSnapshot(),
      licenseNotice:
        'Alpha Vantage offre gratuite (25 req/jour, 5/min, clôture journalière EOD uniquement). Twelve Data Basic reste bloqué pour l’affichage public.',
      notice: isStale
        ? `Données en cache dégradé (actualisation temporairement indisponible : ${staleReason ?? 'erreur amont'}).`
        : coverage.note,
      generatedAt: new Date().toISOString(),
      ...(isStale ? { isStale: true, staleReason } : {}),
      coverage,
      indices,
      commoditiesAndFx: [],
    };
  }

  async getAfricanMarkets(): Promise<AfricanMarketsPayload> {
    // Aucun adaptateur BRVM, NGX ou JSE gratuit officiel n'est connecté : on le signale explicitement.
    const errors: string[] = [];
    for (const adapter of [this.brvmAdapter, this.ngxAdapter, this.jseAdapter]) {
      try {
        await adapter.getLiveOverview();
      } catch (err) {
        errors.push(err instanceof Error ? err.message : adapter.name);
      }
    }
    throw new Error(
      `Aucune bourse africaine temps réel n’est connectée actuellement (${errors.join(' | ')}). Basculez sur le mode Démo pour consulter BRVM, NGX et JSE.`
    );
  }

  async getAllAssets(cacheTtlSeconds = 60): Promise<MarketAsset[]> {
    const overview = await this.getGlobalOverview(cacheTtlSeconds);
    return [...overview.indices, ...overview.commoditiesAndFx];
  }

  async getAssetBySymbol(symbol: string, cacheTtlSeconds = 60): Promise<MarketAsset | null> {
    const assets = await this.getAllAssets(cacheTtlSeconds);
    return assets.find((a) => a.symbol.toUpperCase() === symbol.trim().toUpperCase()) ?? null;
  }
}
