export function formatNumber(value: number, decimals = 2): string {
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPrice(value: number, currency: string): string {
  const decimals = currency === 'XOF' || currency === 'JPY' ? 0 : value < 10 ? 4 : 2;
  return `${formatNumber(value, decimals)} ${currency}`;
}

export function formatUsd(value: number): string {
  return `${new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)} USD`;
}

export function formatPercent(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatNumber(value, 2)} %`;
}

export function formatDateTimeFr(iso: string | null | undefined): string {
  if (!iso) return 'Date inconnue';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Date inconnue';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed);
  } catch {
    return 'Date inconnue';
  }
}

export function formatDateFr(iso: string | null | undefined): string {
  if (!iso) return 'Date inconnue';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Date inconnue';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(parsed);
  } catch {
    return 'Date inconnue';
  }
}

export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
