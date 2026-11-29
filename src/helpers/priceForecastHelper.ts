import type { HassEntity } from '../types/hass';
import { priceUnitFactor } from './pricingHelper';

export interface PricePoint {
  /** Begin van het prijsblok (ms sinds epoch). */
  t: number;
  /** Prijs in hele valuta-eenheden per kWh. */
  v: number;
}

/** Attributen met prijsblokken, in de volgorde waarin we ze proberen. */
const LIST_ATTRIBUTES = [
  'raw_today', 'raw_tomorrow', // Nord Pool (custom)
  'prices_today', 'prices_tomorrow', // ENTSO-e, EnergyZero, Frank Energie
  'prices', // EnergyZero / Frank Energie / generiek
  'forecast', // Zonneplan
  'data', // diverse integraties
];
const TIME_KEYS = ['start', 'from', 'time', 'datetime', 'start_time', 'startsAt', 'hour'];
const VALUE_KEYS = ['value', 'price', 'electricity_price', 'total', 'price_ct_per_kwh', 'marketPrice'];

function toMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e11 ? value * 1000 : value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function pick(item: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const key of keys) if (item[key] !== undefined && item[key] !== null) return item[key];
  return undefined;
}

/**
 * Leest de prijzen voor vandaag en morgen uit de attributen van een prijssensor. Ondersteunt de
 * gangbare vormen: lijsten met {start, value} / {from, price} / {datetime, electricity_price} en de
 * Nord Pool-vorm `today: [0.21, 0.19, ...]` per uur vanaf middernacht.
 */
export function parsePriceForecast(entity: HassEntity | undefined, now = Date.now()): PricePoint[] {
  if (!entity) return [];
  const attrs = entity.attributes ?? {};
  const factor = priceUnitFactor(attrs.unit_of_measurement);
  const byTime = new Map<number, number>();

  for (const name of LIST_ATTRIBUTES) {
    const list = attrs[name];
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const time = toMs(pick(item, TIME_KEYS));
      let value = Number(pick(item, VALUE_KEYS));
      if (time === null || !Number.isFinite(value)) continue;
      // Zonneplan geeft de stroomprijs in 1e-7 €/kWh.
      if (name === 'forecast' && Math.abs(value) > 1000) value /= 10_000_000;
      byTime.set(time, value * factor);
    }
  }

  if (byTime.size === 0) {
    const midnight = new Date(now);
    midnight.setHours(0, 0, 0, 0);
    const day = 86_400_000;
    for (const [name, offset] of [['today', 0], ['tomorrow', day]] as const) {
      const list = attrs[name];
      if (!Array.isArray(list) || list.length === 0) continue;
      const step = day / list.length; // 24 uurprijzen of 96 kwartierprijzen
      list.forEach((value, i) => {
        const n = Number(value);
        if (Number.isFinite(n)) byTime.set(midnight.getTime() + offset + i * step, n * factor);
      });
    }
  }

  return [...byTime.entries()].map(([t, v]) => ({ t, v })).sort((a, b) => a.t - b.t);
}

/** Alleen de blokken van vandaag 00:00 tot het einde van morgen (indien bekend). */
export function forecastWindow(points: readonly PricePoint[], now = Date.now()): PricePoint[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = start.getTime() + 2 * 86_400_000;
  return points.filter((p) => p.t >= start.getTime() && p.t < end);
}

/** Het goedkoopste aaneengesloten blok van `hours` uur vanaf nu, voor "goedkoopst om …". */
export function cheapestWindow(points: readonly PricePoint[], hours: number, now = Date.now()): { start: number; average: number } | null {
  const future = points.filter((p, i) => (points[i + 1]?.t ?? p.t + 3_600_000) > now);
  if (future.length === 0) return null;
  const step = future.length > 1 ? future[1]!.t - future[0]!.t : 3_600_000;
  const size = Math.max(1, Math.round((hours * 3_600_000) / step));
  if (future.length < size) return null;
  let best: { start: number; average: number } | null = null;
  for (let i = 0; i + size <= future.length; i++) {
    const slice = future.slice(i, i + size);
    if (slice[slice.length - 1]!.t - slice[0]!.t > (size - 1) * step + 1000) continue; // gat in de data
    const average = slice.reduce((sum, p) => sum + p.v, 0) / size;
    if (!best || average < best.average) best = { start: slice[0]!.t, average };
  }
  return best;
}
