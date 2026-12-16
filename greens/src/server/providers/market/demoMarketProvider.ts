import type {
  AfricanMarketsPayload,
  MarketAsset,
  MarketOverviewPayload,
  ProviderCoverageInfo,
} from '../../../shared/types.ts';
import { BrvmMarketAdapter } from './brvmAdapter.ts';
import {
  GLOBAL_DEMO_COMMODITIES_FX,
  GLOBAL_DEMO_INDICES,
  GlobalMarketAdapter,
} from './globalAdapter.ts';
import { JseMarketAdapter } from './jseAdapter.ts';
import { NgxMarketAdapter } from './ngxAdapter.ts';
import type { MarketDataProvider, MarketProviderStatus } from './types.ts';

export class DemoMarketProvider implements MarketDataProvider {
  readonly id = 'demo-market';
  readonly name = 'Fournisseur Démo Greens';
  readonly isDemo = true;

  private readonly globalAdapter = new GlobalMarketAdapter();
  private readonly brvmAdapter = new BrvmMarketAdapter();
  private readonly ngxAdapter = new NgxMarketAdapter();
  private readonly jseAdapter = new JseMarketAdapter();

  getStatus(): MarketProviderStatus {
    return {
      id: this.id,
      name: this.name,
      configured: true,
      isDemo: true,
      message:
        'Mode démonstration actif : cours de référence statiques par place (Global, BRVM, NGX, JSE) à des fins pédagogiques uniquement.',
    };
  }

  getExchangeCoverages(): ProviderCoverageInfo[] {
    return [
      this.globalAdapter.getCoverage('demo'),
      this.brvmAdapter.getCoverage('demo'),
      this.ngxAdapter.getCoverage('demo'),
      this.jseAdapter.getCoverage('demo'),
    ];
  }

  async getGlobalOverview(): Promise<MarketOverviewPayload> {
    const usdXof = this.brvmAdapter.getDemoAssets().find((a) => a.symbol === 'USDXOF');
    const nowIso = new Date().toISOString();
    return {
      mode: 'demo',
      providerName: this.name,
      isDemo: true,
      freshnessStatus: 'DEMO',
      fetchedAt: nowIso,
      notice:
        'Données de démonstration statiques (04 déc. 2026). Aucun fournisseur de cotation en temps réel n’est connecté.',
      generatedAt: nowIso,
      coverage: this.globalAdapter.getCoverage('demo'),
      indices: GLOBAL_DEMO_INDICES,
      commoditiesAndFx: usdXof
        ? [...GLOBAL_DEMO_COMMODITIES_FX, usdXof]
        : GLOBAL_DEMO_COMMODITIES_FX,
    };
  }

  async getAfricanMarkets(): Promise<AfricanMarketsPayload> {
    return {
      mode: 'demo',
      providerName: this.name,
      isDemo: true,
      freshnessStatus: 'DEMO',
      notice:
        'Données de démonstration statiques (04 déc. 2026) pour BRVM, NGX et JSE. Aucun flux boursier africain temps réel n’est connecté.',
      generatedAt: new Date().toISOString(),
      exchanges: [
        this.brvmAdapter.getDemoOverview(),
        this.ngxAdapter.getDemoOverview(),
        this.jseAdapter.getDemoOverview(),
      ],
    };
  }

  async getAllAssets(): Promise<MarketAsset[]> {
    return [
      ...this.globalAdapter.getDemoAssets(),
      ...this.brvmAdapter.getDemoAssets(),
      ...this.ngxAdapter.getDemoAssets(),
      ...this.jseAdapter.getDemoAssets(),
    ];
  }

  async getAssetBySymbol(symbol: string): Promise<MarketAsset | null> {
    const normalized = symbol.trim().toUpperCase();
    const all = await this.getAllAssets();
    return all.find((a) => a.symbol.toUpperCase() === normalized) ?? null;
  }
}
