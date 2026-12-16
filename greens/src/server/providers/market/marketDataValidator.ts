import type {
  DataValidationStatus,
  MarketAsset,
  MarketRegion,
} from '../../../shared/types.ts';

export interface MarketValidationResult {
  status: DataValidationStatus;
  issues: string[];
  warnings: string[];
  staleAgeDays: number | null;
  checkedAt: string;
}

const EXPECTED_CURRENCY_BY_REGION: Partial<Record<MarketRegion, string>> = {
  BRVM: 'XOF',
  NGX: 'NGN',
  JSE: 'ZAR',
};

const KNOWN_EXCHANGE_CURRENCY: Record<string, string> = {
  'NYSE Arca': 'USD',
  NASDAQ: 'USD',
  'NYSE / CBOE': 'USD',
  BRVM: 'XOF',
  NGX: 'NGN',
  JSE: 'ZAR',
};

export interface MarketValidationOptions {
  nowMs?: number;
  maxLiveStalenessDays?: number;
  maxSingleSessionMovePercent?: number;
  maxHistoryJumpPercent?: number;
}

function parseTimestampMs(raw: string | undefined): number | null {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Moteur déterministe de validation des données financières GREENS.
 * Détecte :
 * - prix négatifs, nuls ou non finis
 * - bornes intraday incohérentes (dayLow > dayHigh ou cours aberrant hors fourchette)
 * - variations journalières impossibles ou incohérence change vs changePercent
 * - dates futures, dates invalides ou séries obsolètes (staleness)
 * - doublons ou pics aberrants dans l'historique
 * - incohérences de devise par place financière
 * - champs obligatoires manquants
 *
 * Ne substitue JAMAIS une donnée suspecte ou rejetée par une donnée de démonstration.
 */
export function validateMarketAsset(
  asset: MarketAsset,
  options: MarketValidationOptions = {}
): MarketValidationResult {
  const nowMs = options.nowMs ?? Date.now();
  const maxLiveStalenessDays = options.maxLiveStalenessDays ?? 6;
  const maxSingleSessionMovePercent = options.maxSingleSessionMovePercent ?? 65;
  const maxHistoryJumpPercent = options.maxHistoryJumpPercent ?? 80;

  const issues: string[] = [];
  const warnings: string[] = [];
  let rejected = false;

  // 1. Champs essentiels
  if (!asset.symbol?.trim() || !asset.name?.trim() || !asset.exchange?.trim()) {
    issues.push('Champs identifiants manquants (symbol, name ou exchange).');
    rejected = true;
  }
  if (!asset.currency?.trim() || !/^[A-Z]{3}$/.test(asset.currency.trim().toUpperCase())) {
    issues.push(`Devise manquante ou invalide (« ${asset.currency ?? ''} »).`);
    rejected = true;
  }

  // 2. Prix nul, négatif ou non fini
  if (!Number.isFinite(asset.price) || asset.price <= 0) {
    issues.push(`Cours invalide ou négatif/nul (${String(asset.price)}).`);
    rejected = true;
  }

  // 3. Cohérence plus haut / plus bas séance
  if (!Number.isFinite(asset.dayHigh) || !Number.isFinite(asset.dayLow)) {
    issues.push('Bornes de séance (dayHigh/dayLow) manquantes ou non numériques.');
    rejected = true;
  } else if (asset.dayHigh <= 0 || asset.dayLow <= 0) {
    issues.push(`Bornes de séance négatives ou nulles (low=${asset.dayLow}, high=${asset.dayHigh}).`);
    rejected = true;
  } else if (asset.dayLow > asset.dayHigh) {
    issues.push(
      `Fourchette de séance inversée : plus bas (${asset.dayLow}) > plus haut (${asset.dayHigh}).`
    );
    rejected = true;
  } else if (
    Number.isFinite(asset.price) &&
    asset.price > 0 &&
    (asset.price > asset.dayHigh * 1.05 || asset.price < asset.dayLow * 0.95)
  ) {
    issues.push(
      `Cours (${asset.price}) nettement hors fourchette de séance [${asset.dayLow} ; ${asset.dayHigh}].`
    );
  }

  // 4. Variations impossibles / incohérences
  if (!Number.isFinite(asset.changePercent)) {
    issues.push('Variation en pourcentage (changePercent) non numérique.');
    rejected = true;
  } else if (asset.changePercent <= -95 || asset.changePercent >= 500) {
    issues.push(
      `Variation journalière impossible (${asset.changePercent}%) détectée : donnée rejetée.`
    );
    rejected = true;
  } else if (Math.abs(asset.changePercent) > maxSingleSessionMovePercent) {
    issues.push(
      `Variation journalière extrême (${asset.changePercent}%) supérieure au seuil d’alerte (${maxSingleSessionMovePercent}%).`
    );
  }

  if (Number.isFinite(asset.change) && Number.isFinite(asset.price) && asset.price > 0) {
    const prevClose = asset.price - asset.change;
    if (prevClose <= 0 && asset.change !== 0) {
      issues.push('Variation absolue incohérente impliquant une clôture précédente <= 0.');
      rejected = true;
    } else if (prevClose > 0) {
      const impliedPct = (asset.change / prevClose) * 100;
      if (Math.abs(impliedPct - asset.changePercent) > 2.5) {
        issues.push(
          `Incohérence interne entre variation absolue (${asset.change}) et relative (${asset.changePercent}% vs ${impliedPct.toFixed(2)}% calculé).`
        );
      }
    }
  }

  // 5. Cohérence devise / place financière
  const normalizedCurrency = asset.currency?.trim().toUpperCase();
  const expectedRegionCurrency = EXPECTED_CURRENCY_BY_REGION[asset.region];
  if (
    expectedRegionCurrency &&
    asset.category !== 'DEVISE' &&
    normalizedCurrency !== expectedRegionCurrency
  ) {
    issues.push(
      `Incohérence devise/marché : place ${asset.region} attendue en ${expectedRegionCurrency}, reçu ${normalizedCurrency}.`
    );
    rejected = true;
  }
  const expectedExchangeCurrency = KNOWN_EXCHANGE_CURRENCY[asset.exchange];
  if (
    expectedExchangeCurrency &&
    asset.category !== 'DEVISE' &&
    normalizedCurrency &&
    normalizedCurrency !== expectedExchangeCurrency
  ) {
    issues.push(
      `Incohérence devise/bourse : ${asset.exchange} cote en ${expectedExchangeCurrency}, reçu ${normalizedCurrency}.`
    );
    rejected = true;
  }

  // 6. Horodatage, dates futures et fraîcheur (staleness)
  const effectiveTsRaw = asset.sourceTimestamp ?? asset.lastUpdated;
  const effectiveTsMs = parseTimestampMs(effectiveTsRaw);
  let staleAgeDays: number | null = null;

  if (effectiveTsMs === null) {
    issues.push(`Horodatage source absent ou invalide (« ${effectiveTsRaw ?? ''} »).`);
    rejected = true;
  } else {
    // Rejeter toute date manifestement future (> +24h pour absorber les fuseaux)
    if (effectiveTsMs - nowMs > 24 * 60 * 60 * 1000) {
      issues.push(`Horodatage futur détecté (${effectiveTsRaw}).`);
      rejected = true;
    }

    staleAgeDays = Math.max(0, Math.floor((nowMs - effectiveTsMs) / (24 * 60 * 60 * 1000)));
    if (!asset.isDemo && staleAgeDays > maxLiveStalenessDays) {
      issues.push(
        `Données de marché anciennes : dernière séance datée de ${staleAgeDays} jours (${effectiveTsRaw}).`
      );
    }
  }

  // 7. Audit de la série historique (doublons, valeurs nulles, pics aberrants, dates futures)
  if (Array.isArray(asset.history)) {
    const seenDates = new Set<string>();
    let prevVal: number | null = null;

    for (let i = 0; i < asset.history.length; i += 1) {
      const pt = asset.history[i];
      if (!Number.isFinite(pt.value) || pt.value <= 0) {
        issues.push(`Point historique invalide à l’index ${i} (${pt.date}: ${String(pt.value)}).`);
        rejected = true;
        continue;
      }

      const dateKey = pt.date.trim();
      if (seenDates.has(dateKey)) {
        issues.push(`Doublon de date détecté dans l’historique (${dateKey}).`);
      }
      seenDates.add(dateKey);

      if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        const ptMs = Date.parse(`${dateKey}T21:00:00Z`);
        if (Number.isFinite(ptMs) && ptMs - nowMs > 24 * 60 * 60 * 1000) {
          issues.push(`Date future détectée dans l’historique (${dateKey}).`);
          rejected = true;
        }
      }

      if (prevVal !== null && prevVal > 0) {
        const stepPct = Math.abs(((pt.value - prevVal) / prevVal) * 100);
        if (stepPct > maxHistoryJumpPercent) {
          issues.push(
            `Variation historique aberrante (${stepPct.toFixed(1)}%) le ${dateKey} (${prevVal} -> ${pt.value}).`
          );
        }
      }
      prevVal = pt.value;
    }

    if (asset.history.length > 0 && Number.isFinite(asset.price) && asset.price > 0) {
      const lastPoint = asset.history[asset.history.length - 1];
      if (lastPoint && lastPoint.value > 0) {
        const deviationPct = Math.abs(((asset.price - lastPoint.value) / lastPoint.value) * 100);
        if (deviationPct > 25) {
          warnings.push(
            `Écart important (${deviationPct.toFixed(1)}%) entre le cours courant (${asset.price}) et le dernier point historique (${lastPoint.value}).`
          );
        }
      }
    }
  }

  const allFindings = [...issues, ...warnings];
  const status: DataValidationStatus = rejected
    ? 'REJECTED'
    : allFindings.length > 0
      ? 'SUSPECT'
      : 'VALID';

  return {
    status,
    issues: allFindings,
    warnings,
    staleAgeDays,
    checkedAt: new Date(nowMs).toISOString(),
  };
}

/**
 * Détecte les contradictions entre deux observations du même actif issues de sources distinctes.
 */
export function validateCrossProviderObservations(observations: MarketAsset[]): {
  consistent: boolean;
  status: DataValidationStatus;
  discrepancies: string[];
} {
  if (observations.length < 2) {
    return { consistent: true, status: 'VALID', discrepancies: [] };
  }

  const discrepancies: string[] = [];
  let rejected = false;
  const baseline = observations[0];

  for (let i = 1; i < observations.length; i += 1) {
    const candidate = observations[i];
    if (candidate.symbol.toUpperCase() !== baseline.symbol.toUpperCase()) {
      continue;
    }

    if (candidate.currency.toUpperCase() !== baseline.currency.toUpperCase()) {
      discrepancies.push(
        `Contradiction de devise pour ${baseline.symbol} : ${baseline.provider ?? baseline.dataSourceLabel} (${baseline.currency}) vs ${candidate.provider ?? candidate.dataSourceLabel} (${candidate.currency}).`
      );
      rejected = true;
      continue;
    }

    if (
      baseline.price > 0 &&
      candidate.price > 0 &&
      baseline.sessionDate &&
      candidate.sessionDate &&
      baseline.sessionDate === candidate.sessionDate &&
      baseline.dataType === candidate.dataType
    ) {
      const relDiffPct = Math.abs(((candidate.price - baseline.price) / baseline.price) * 100);
      if (relDiffPct > 5) {
        discrepancies.push(
          `Contradiction inter-fournisseurs sur ${baseline.symbol} (${baseline.sessionDate}, ${baseline.dataType ?? 'cotation'}) : ${baseline.price} vs ${candidate.price} ${baseline.currency} (écart ${relDiffPct.toFixed(2)}%).`
        );
      }
    }
  }

  return {
    consistent: discrepancies.length === 0,
    status: rejected ? 'REJECTED' : discrepancies.length > 0 ? 'SUSPECT' : 'VALID',
    discrepancies,
  };
}
