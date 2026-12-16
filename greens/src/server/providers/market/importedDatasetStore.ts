import fs from 'node:fs';
import path from 'node:path';
import type { ImportedOhlcvDataset, MarketAsset } from '../../../shared/types.ts';
import { datasetToMarketAsset } from './tradingViewCsvParser.ts';

const DEFAULT_DATASETS_PATH = path.resolve(process.cwd(), '.data', 'imported-datasets.json');

export class ImportedDatasetStore {
  private readonly filePath: string;
  private readonly memoryOnly: boolean;
  private cache: Map<string, ImportedOhlcvDataset> | null = null;

  constructor(filePath: string = DEFAULT_DATASETS_PATH) {
    this.memoryOnly = filePath === ':memory:';
    this.filePath = filePath;
  }

  private ensureLoaded(): Map<string, ImportedOhlcvDataset> {
    if (this.cache) return this.cache;
    const map = new Map<string, ImportedOhlcvDataset>();
    if (this.memoryOnly) {
      this.cache = map;
      return map;
    }

    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as ImportedOhlcvDataset[];
        if (Array.isArray(parsed)) {
          for (const ds of parsed) {
            if (ds && typeof ds.symbol === 'string' && Array.isArray(ds.candles) && ds.candles.length > 0) {
              map.set(ds.symbol.toUpperCase(), ds);
            }
          }
        }
      }
    } catch {
      // Démarre avec un store vide si le fichier est corrompu ou illisible
    }

    this.cache = map;
    return map;
  }

  private persist(): void {
    if (this.memoryOnly) return;
    const map = this.ensureLoaded();
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.filePath}.tmp.${process.pid}`;
    const payload = JSON.stringify(Array.from(map.values()), null, 2);
    fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  listDatasets(): ImportedOhlcvDataset[] {
    const map = this.ensureLoaded();
    return Array.from(map.values()).sort((a, b) => b.importedAt.localeCompare(a.importedAt));
  }

  listAssets(): MarketAsset[] {
    return this.listDatasets().map(datasetToMarketAsset);
  }

  getDataset(symbol: string): ImportedOhlcvDataset | null {
    const map = this.ensureLoaded();
    return map.get(symbol.trim().toUpperCase()) ?? null;
  }

  getAsset(symbol: string): MarketAsset | null {
    const ds = this.getDataset(symbol);
    return ds ? datasetToMarketAsset(ds) : null;
  }

  upsertDataset(dataset: ImportedOhlcvDataset): ImportedOhlcvDataset {
    const map = this.ensureLoaded();
    const normalized: ImportedOhlcvDataset = {
      ...dataset,
      symbol: dataset.symbol.trim().toUpperCase(),
    };
    map.set(normalized.symbol, normalized);
    this.persist();
    return normalized;
  }

  deleteDataset(symbol: string): boolean {
    const map = this.ensureLoaded();
    const deleted = map.delete(symbol.trim().toUpperCase());
    if (deleted) {
      this.persist();
    }
    return deleted;
  }

  clear(): void {
    this.cache = new Map();
    if (!this.memoryOnly && fs.existsSync(this.filePath)) {
      fs.rmSync(this.filePath, { force: true });
    }
  }
}

export const defaultImportedDatasetStore = new ImportedDatasetStore();
