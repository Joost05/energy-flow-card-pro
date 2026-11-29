import type { Hass } from '../types/hass';

/**
 * Langetermijnstatistieken uit de Home Assistant-recorder.
 *
 * Ruwe historie (`history/period`) wordt standaard na 10 dagen opgeschoond. Voor "deze week" en
 * vooral "deze maand" mist er dan data. De recorder bewaart voor sensoren met een `state_class`
 * daarnaast statistieken (5 minuten voor de korte termijn, per uur voor altijd). Die zijn kleiner,
 * blijven bewaard en zijn al gecorrigeerd voor meterresets.
 */

export type StatPeriod = '5minute' | 'hour' | 'day';

export interface StatBucket {
  start: number;
  end: number;
  /** Verandering binnen dit interval (alleen bij tellers zoals kWh en m³). */
  change: number | null;
  /** Gemiddelde binnen dit interval (bij meetwaarden zoals een prijs). */
  mean: number | null;
  /** Laatste staat van de teller aan het einde van het interval. */
  state: number | null;
}

interface RawStatBucket {
  start?: number | string;
  end?: number | string;
  change?: number | null;
  mean?: number | null;
  state?: number | null;
}

const PERIOD_MS: Record<StatPeriod, number> = { '5minute': 300_000, hour: 3_600_000, day: 86_400_000 };

function toMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e11 ? value * 1000 : value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Haalt statistieken voor meerdere entiteiten in één WebSocket-bericht op. Energie wordt in kWh
 * en volume in m³ teruggegeven, ongeacht de eenheid van de sensor. Geeft null als de API niet
 * beschikbaar is of faalt; de aanroeper valt dan terug op ruwe historie.
 */
export async function fetchStatistics(
  hass: Hass,
  ids: readonly string[],
  start: number,
  end: number,
  period: StatPeriod,
): Promise<Map<string, StatBucket[]> | null> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!hass.callWS || unique.length === 0) return null;
  let response: Record<string, RawStatBucket[]> | undefined;
  try {
    response = await hass.callWS<Record<string, RawStatBucket[]>>({
      type: 'recorder/statistics_during_period',
      start_time: new Date(start).toISOString(),
      end_time: new Date(end).toISOString(),
      statistic_ids: unique,
      period,
      types: ['change', 'mean', 'state'],
      units: { energy: 'kWh', volume: 'm³' },
    });
  } catch {
    return null;
  }
  if (!response || typeof response !== 'object') return null;
  const result = new Map<string, StatBucket[]>();
  for (const id of unique) {
    const rows = Array.isArray(response[id]) ? response[id]! : [];
    const buckets: StatBucket[] = [];
    for (const row of rows) {
      const s = toMs(row.start);
      if (s === null) continue;
      buckets.push({
        start: s,
        end: toMs(row.end) ?? s + PERIOD_MS[period],
        change: finite(row.change),
        mean: finite(row.mean),
        state: finite(row.state),
      });
    }
    buckets.sort((a, b) => a.start - b.start);
    if (buckets.length) result.set(id, buckets);
  }
  return result;
}

/** Zet een tellerwaarde om naar de eenheid waarin de statistieken terugkomen (kWh of m³). */
export function toStatUnit(value: number, unit: unknown): number {
  const u = typeof unit === 'string' ? unit.trim().toLowerCase().replace('m3', 'm³') : '';
  switch (u) {
    case 'wh': return value / 1000;
    case 'mwh': return value * 1000;
    case 'gj': return value * 277.7778;
    case 'mj': return value * 0.2777778;
    case 'l': return value / 1000;
    case 'ft³':
    case 'ft3': return value * 0.0283168;
    case 'ccf': return value * 2.83168;
    default: return value;
  }
}

/** Is de eenheid een volume (gas in m³, liter, ...) in plaats van energie? */
export function isVolumeUnit(unit: unknown): boolean {
  const u = typeof unit === 'string' ? unit.trim().toLowerCase().replace('m3', 'm³') : '';
  return u === 'm³' || u === 'l' || u === 'ft³' || u === 'ft3' || u === 'ccf';
}

/**
 * Toename van een oplopende teller tussen twee standen. Zoals Home Assistant geldt alleen een daling van
 * meer dan 10% als meterreset; een kleine daling is afronding of ruis en telt als nul.
 */
export function counterStep(previous: number, current: number): number {
  if (current >= previous) return current - previous;
  return current < previous * 0.9 ? Math.max(0, current) : 0;
}

/**
 * Hoeveel een teller binnen [start, end) is opgelopen. De statistieken dekken alleen afgeronde
 * intervallen; het stuk sinds het laatste interval komt uit de live waarde van de sensor.
 * Geeft null als er geen enkel bruikbaar interval is.
 */
export function counterDelta(buckets: readonly StatBucket[] | undefined, live: number | null, start: number, end: number): number | null {
  if (!buckets || buckets.length === 0) return null;
  let total = 0;
  let used = 0;
  let lastEnd = -Infinity;
  let lastState: number | null = null;
  for (const b of buckets) {
    if (b.start < start || b.start >= end) continue;
    if (b.change !== null) {
      total += b.change;
      used++;
    }
    if (b.end > lastEnd) {
      lastEnd = b.end;
      lastState = b.state;
    }
  }
  if (used === 0 && lastState === null) return null;
  if (live !== null && lastState !== null && lastEnd < end) {
    total += counterStep(lastState, live);
  }
  return Math.max(0, total);
}

/**
 * Kosten van een teller met een prijs per interval. `priceBuckets` zijn de gemiddelde prijzen per
 * interval (dynamisch tarief); zonder geldige prijs voor een interval geldt `fallbackPrice`.
 */
export function pricedCounter(
  buckets: readonly StatBucket[] | undefined,
  live: number | null,
  start: number,
  end: number,
  fallbackPrice: number,
  priceBuckets?: readonly StatBucket[],
  priceFactor = 1,
): number | null {
  if (!buckets || buckets.length === 0) return null;
  const priceByStart = new Map<number, number>();
  for (const p of priceBuckets ?? []) if (p.mean !== null) priceByStart.set(p.start, p.mean * priceFactor);
  let cost = 0;
  let lastEnd = -Infinity;
  let lastState: number | null = null;
  let any = false;
  for (const b of buckets) {
    if (b.start < start || b.start >= end) continue;
    if (b.change !== null && b.change > 0) cost += b.change * (priceByStart.get(b.start) ?? fallbackPrice);
    if (b.change !== null || b.state !== null) any = true;
    if (b.end > lastEnd) {
      lastEnd = b.end;
      lastState = b.state;
    }
  }
  if (!any) return null;
  if (live !== null && lastState !== null && lastEnd < end) {
    cost += counterStep(lastState, live) * fallbackPrice;
  }
  return cost;
}
