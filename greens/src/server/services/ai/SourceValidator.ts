import type { NewsArticle, NewsCitation } from '../../../shared/types.ts';
import type { UnifiedAnalysisOutput } from './UnifiedAnalysisSchema.ts';

export interface SourceValidationReport {
  ok: boolean;
  verifiedSources: string[];
  unverifiedSources: string[];
  errors: string[];
}

function isDisallowedUrlSchemeOrHost(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return `Protocole non autorisé (${parsed.protocol})`;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.')
    ) {
      return `Hôte local ou privé non autorisé (${host})`;
    }
    return null;
  } catch {
    return 'URL syntaxiquement invalide';
  }
}

export class SourceValidator {
  /**
   * Vérifie que toutes les URLs citées ou mentionnées proviennent des dépêches fournies au dossier.
   */
  static validate(
    parsed: UnifiedAnalysisOutput,
    contextNews: Array<Pick<NewsArticle, 'url' | 'source'> | Pick<NewsCitation, 'url' | 'source'>>,
    options: { strictRejectUnverified?: boolean } = { strictRejectUnverified: true }
  ): SourceValidationReport {
    const allowedUrls = new Set(
      contextNews.map((n) => n.url.trim().replace(/[.,;!?]+$/, '').toLowerCase()).filter(Boolean)
    );
    const allowedHosts = new Set(
      contextNews
        .map((n) => {
          try {
            return new URL(n.url).host.toLowerCase();
          } catch {
            return '';
          }
        })
        .filter(Boolean)
    );
    const allowedSourceNames = new Set(
      contextNews.map((n) => n.source.trim().toLowerCase()).filter(Boolean)
    );

    const textPool = [
      parsed.executiveSummary,
      parsed.newsSentimentSummary,
      ...(parsed.citedSources ?? []),
      ...(parsed.verifiedFactsUsed ?? []),
    ].join(' ');

    const foundUrls = Array.from(
      new Set(
        (textPool.match(/https?:\/\/[^\s"'<>)\]]+/gi) ?? []).map((u) =>
          u.replace(/[.,;!?]+$/, '')
        )
      )
    );

    const verifiedSources: string[] = [];
    const unverifiedSources: string[] = [];
    const errors: string[] = [];

    for (const rawUrl of foundUrls) {
      const safetyIssue = isDisallowedUrlSchemeOrHost(rawUrl);
      if (safetyIssue) {
        unverifiedSources.push(rawUrl);
        errors.push(`${safetyIssue} : ${rawUrl}`);
        continue;
      }

      const normalized = rawUrl.toLowerCase();
      const host = new URL(normalized).host.toLowerCase();
      if (allowedUrls.has(normalized) || allowedHosts.has(host)) {
        verifiedSources.push(rawUrl);
      } else {
        unverifiedSources.push(rawUrl);
        errors.push(`Source URL non vérifiée ou absente du dossier fourni (${host}).`);
      }
    }

    for (const entry of parsed.citedSources ?? []) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      if (/^https?:\/\//i.test(trimmed)) continue;
      const lower = trimmed.toLowerCase();
      const matchesSource = Array.from(allowedSourceNames).some(
        (name) => lower.includes(name) || name.includes(lower)
      );
      if (matchesSource) {
        if (!verifiedSources.includes(trimmed)) verifiedSources.push(trimmed);
      } else {
        if (!unverifiedSources.includes(trimmed)) unverifiedSources.push(trimmed);
        if (options.strictRejectUnverified === false) {
          errors.push(`Référence citée non vérifiée dans le dossier : ${trimmed}`);
        }
      }
    }

    const strict = options.strictRejectUnverified !== false;
    return {
      ok: strict ? errors.length === 0 : true,
      verifiedSources,
      unverifiedSources,
      errors,
    };
  }
}
