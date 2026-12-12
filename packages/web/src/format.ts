import type { QuotaMetric } from '@g1/shared';

export function formatMetricValue(val: number, unit: QuotaMetric['unit']): string {
  if (unit === 'pct') return `${val.toFixed(0)}%`;
  if (unit === 'bytes') {
    const tb = val / 1024 ** 4;
    if (tb >= 0.1) return `${tb.toFixed(2)} TB`;
    const gb = val / 1024 ** 3;
    return `${gb.toFixed(1)} GB`;
  }
  if (unit === 'credits') return `${val.toLocaleString()} cr`;
  if (unit === 'currency_pln') return `PLN ${val.toFixed(2)}`;
  if (unit === 'currency_usd') return `$${val.toFixed(2)}`;
  return val.toLocaleString();
}
