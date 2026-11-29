import type { ResolvedConfig, ResolvedPricingConfig } from '../config/CardConfig';
import type { Hass } from '../types/hass';
import { fetchGridFinancialsRange, priceUnitFactor, readPrices } from './pricingHelper';
import { counterDelta, counterStep, fetchStatistics, isVolumeUnit, pricedCounter, toStatUnit, type StatBucket } from './statisticsHelper';

export type EnergyStatsPeriod = 'today' | 'week' | 'month';

export interface EnergyStats {
  period: EnergyStatsPeriod;
  start: number;
  end: number;
  consumptionKWh: number | null;
  importKWh: number | null;
  exportKWh: number | null;
  solarKWh: number | null;
  batteryChargedKWh: number | null;
  batteryDischargedKWh: number | null;
  importCost: number | null;
  exportRevenue: number | null;
  netCost: number | null;
  selfConsumptionPct: number | null;
  selfSufficiencyPct: number | null;
  /** Gasverbruik in m³ (of kWh als de gasmeter in kWh telt); null zonder gasmeter. */
  gasUsage?: number | null;
  gasUnit?: 'm³' | 'kWh';
  gasCost?: number | null;
  /** Waar de cijfers vandaan komen: recorder-statistieken, ruwe historie of een mix. */
  source?: 'statistics' | 'history' | 'mixed';
}

interface RawHistoryState {
  entity_id?: string;
  state: string;
  last_changed?: string;
  last_updated?: string;
}

function energyToKWh(value: number, unit: unknown): number {
  const u = typeof unit === 'string' ? unit.trim().toLowerCase() : '';
  if (u === 'wh') return value / 1000;
  if (u === 'mwh') return value * 1000;
  return value;
}

function rangeFor(period: EnergyStatsPeriod, now = Date.now()): { start: number; end: number } {
  const d = new Date(now);
  if (period === 'today') {
    d.setHours(0, 0, 0, 0);
    return { start: d.getTime(), end: now };
  }
  if (period === 'week') {
    d.setHours(0, 0, 0, 0);
    const weekday = (d.getDay() + 6) % 7; // maandag = 0
    d.setDate(d.getDate() - weekday);
    return { start: d.getTime(), end: now };
  }
  d.setHours(0, 0, 0, 0);
  d.setDate(1);
  return { start: d.getTime(), end: now };
}

function finiteState(hass: Hass, entityId: string | undefined): number | null {
  if (!entityId) return null;
  const state = hass.states[entityId];
  if (!state || state.state === 'unknown' || state.state === 'unavailable') return null;
  const n = Number(String(state.state).replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return energyToKWh(n, state.attributes?.unit_of_measurement);
}

function rawHistoryMap(response: RawHistoryState[][] | undefined, ids: readonly string[]): Map<string, RawHistoryState[]> {
  const byId = new Map<string, RawHistoryState[]>();
  for (let i = 0; i < (response ?? []).length; i++) {
    const arr = response?.[i] ?? [];
    const id = arr.find((x) => x.entity_id)?.entity_id ?? ids[i];
    if (id) byId.set(id, arr);
  }
  return byId;
}

function deltaForEntity(
  hass: Hass,
  entityId: string | undefined,
  states: readonly RawHistoryState[],
  start: number,
  end: number,
): number | null {
  if (!entityId) return null;
  const current = hass.states[entityId];
  if (!current) return null;
  const unit = current.attributes?.unit_of_measurement;
  const points: Array<{ t: number; v: number }> = [];
  for (const s of states) {
    const n = Number(String(s.state).replace(',', '.'));
    const stamp = s.last_changed ?? s.last_updated;
    if (!Number.isFinite(n) || !stamp) continue;
    points.push({ t: Date.parse(stamp), v: energyToKWh(n, unit) });
  }
  const live = finiteState(hass, entityId);
  if (live !== null) points.push({ t: end, v: live });
  points.sort((a, b) => a.t - b.t);
  if (points.length === 0) return null;

  let baseline = points[0]!.v;
  for (const p of points) {
    if (p.t <= start) baseline = p.v;
    else break;
  }
  let total = 0;
  let previous = baseline;
  for (const p of points) {
    if (p.t <= start || p.t > end) continue;
    total += counterStep(previous, p.v);
    previous = p.v;
  }
  return total;
}

function chooseEnergyEntity(node: { config: Record<string, unknown> }, period: EnergyStatsPeriod, totalKey: string, todayKey?: string): string | undefined {
  const total = typeof node.config[totalKey] === 'string' ? String(node.config[totalKey]) : undefined;
  const today = todayKey && typeof node.config[todayKey] === 'string' ? String(node.config[todayKey]) : undefined;
  return period === 'today' ? (today ?? total) : total;
}

function sumKnown(values: Array<number | null>): number | null {
  if (values.length === 0 || values.some((v) => v === null)) return null;
  let total = 0;
  for (const value of values) total += value ?? 0;
  return total;
}

export async function fetchEnergyStats(
  hass: Hass,
  cfg: ResolvedConfig,
  period: EnergyStatsPeriod,
  pricing: ResolvedPricingConfig,
  now = Date.now(),
): Promise<EnergyStats | null> {
  if (!hass.callApi && !hass.callWS) return null;
  const { start, end } = rangeFor(period, now);
  const grid = cfg.nodes.find((n) => n.type === 'grid');
  const gasNodes = cfg.nodes.filter((n) => n.type === 'gas');
  if (!grid && gasNodes.length === 0) return null;

  const importEntity = grid?.config.energy_import_entity;
  const exportEntity = grid?.config.energy_export_entity;
  // Dubbele tarieven (T1/T2): extra tellers worden bij de hoofdteller opgeteld.
  const importIds = [importEntity, ...extraCounters(grid?.config.energy_import_entities)].filter((x): x is string => !!x);
  const exportIds = [exportEntity, ...extraCounters(grid?.config.energy_export_entities)].filter((x): x is string => !!x);
  const solarNodes = cfg.nodes.filter((n) => n.type === 'solar' || n.type === 'producer');
  const batteryNodes = cfg.nodes.filter((n) => n.type === 'battery');

  const solarEntities = solarNodes.map((n) => chooseEnergyEntity(n as any, period, 'energy_total_entity', 'energy_today_entity'));
  const chargedEntities = batteryNodes.map((n) => chooseEnergyEntity(n as any, period, 'energy_charged_entity'));
  const dischargedEntities = batteryNodes.map((n) => chooseEnergyEntity(n as any, period, 'energy_discharged_entity'));
  const gasEntities = gasNodes.map((n) => chooseEnergyEntity(n as any, period, 'energy_total_entity', 'energy_today_entity'));

  const counterIds = [...new Set([
    ...importIds,
    ...exportIds,
    ...solarEntities,
    ...chargedEntities,
    ...dischargedEntities,
    ...gasEntities,
  ].filter((x): x is string => !!x))];
  const priceIds = pricing.mode === 'entities'
    ? [pricing.importPriceEntity, pricing.exportPriceEntity, pricing.gasPriceEntity].filter((x): x is string => !!x)
    : pricing.gasPriceEntity ? [pricing.gasPriceEntity] : [];

  // 1. Recorder-statistieken: 5 minuten voor vandaag, per uur voor week en maand.
  const stats = await fetchStatistics(hass, [...counterIds, ...priceIds], start, end, period === 'today' ? '5minute' : 'hour');
  // Start from the raw state: finiteState already converts Wh/MWh and toStatUnit would do it again.
  const live = (id: string): number | null => {
    const state = hass.states[id];
    if (!state || finiteState(hass, id) === null) return null;
    return toStatUnit(Number(String(state.state).replace(',', '.')), state.attributes?.unit_of_measurement);
  };
  const statDelta = new Map<string, number>();
  for (const id of counterIds) {
    const d = counterDelta(stats?.get(id), live(id), start, end);
    if (d !== null) statDelta.set(id, d);
  }

  // 2. Ruwe historie alleen voor tellers zonder statistieken (geen state_class, oude HA).
  const missing = counterIds.filter((id) => !statDelta.has(id));
  let byId = new Map<string, RawHistoryState[]>();
  if (missing.length && hass.callApi) {
    const path = `history/period/${new Date(start).toISOString()}?filter_entity_id=${encodeURIComponent(missing.join(','))}` +
      `&end_time=${encodeURIComponent(new Date(end).toISOString())}&minimal_response&no_attributes&significant_changes_only`;
    try {
      const response = await hass.callApi<RawHistoryState[][]>('GET', path);
      byId = rawHistoryMap(response, missing);
    } catch {
      if (statDelta.size === 0) return null;
    }
  }

  const delta = (id: string | undefined): number | null => {
    if (!id) return null;
    if (statDelta.has(id)) return statDelta.get(id)!;
    return deltaForEntity(hass, id, byId.get(id) ?? [], start, end);
  };
  const importKWh = importIds.length ? sumKnown(importIds.map(delta)) : null;
  const exportKWh = exportIds.length ? sumKnown(exportIds.map(delta)) : null;
  const solarValues = solarEntities.map(delta);
  const chargedValues = chargedEntities.map(delta);
  const dischargedValues = dischargedEntities.map(delta);

  const solarKWh = solarNodes.length === 0 ? 0 : sumKnown(solarValues);
  const batteryChargedKWh = batteryNodes.length === 0 ? 0 : sumKnown(chargedValues);
  const batteryDischargedKWh = batteryNodes.length === 0 ? 0 : sumKnown(dischargedValues);

  let consumptionKWh: number | null = null;
  if (grid && importKWh !== null && exportKWh !== null && solarKWh !== null && batteryChargedKWh !== null && batteryDischargedKWh !== null) {
    consumptionKWh = Math.max(0, importKWh + solarKWh + batteryDischargedKWh - exportKWh - batteryChargedKWh);
  }

  // Gas: meerdere gasmeters worden opgeteld. m³ tenzij alle gasmeters in kWh tellen.
  let gasUsage: number | null | undefined;
  let gasUnit: 'm³' | 'kWh' | undefined;
  if (gasNodes.length) {
    const ids = gasEntities.filter((x): x is string => !!x);
    gasUnit = ids.length && ids.every((id) => !isVolumeUnit(hass.states[id]?.attributes?.unit_of_measurement) && hass.states[id]) ? 'kWh' : 'm³';
    gasUsage = ids.length ? sumKnown(ids.map((id) => {
      if (statDelta.has(id)) return statDelta.get(id)!;
      const d = deltaForEntity(hass, id, byId.get(id) ?? [], start, end);
      if (d === null) return null;
      // deltaForEntity rekent Wh→kWh; voor volume zetten we liter/ft³ om naar m³.
      const unit = hass.states[id]?.attributes?.unit_of_measurement;
      return isVolumeUnit(unit) ? toStatUnit(d, unit) : d;
    })) : null;
  }

  // Kosten: statistieken (met uurprijzen bij dynamische tarieven) of de oude historieberekening.
  let financials: { importCost: number; exportRevenue: number } | null = null;
  if (pricing.mode !== 'none' && grid) {
    financials = statFinancials(hass, stats, pricing, importIds, exportIds, start, end, live);
    if (!financials && importIds.length <= 1 && exportIds.length <= 1) {
      financials = await fetchGridFinancialsRange(hass, importEntity, exportEntity, pricing, start, end);
    }
  }
  let gasCost: number | null | undefined;
  if (gasNodes.length && (pricing.gasPrice !== undefined || pricing.gasPriceEntity) && pricing.mode !== 'none') {
    const fallback = readPrices(pricing, hass).gasPrice ?? null;
    if (fallback === null) gasCost = null;
    else {
      const factor = priceUnitFactor(pricing.gasPriceEntity ? hass.states[pricing.gasPriceEntity]?.attributes?.unit_of_measurement : undefined);
      const priceBuckets = pricing.gasPriceEntity ? stats?.get(pricing.gasPriceEntity) : undefined;
      const parts = gasEntities.filter((x): x is string => !!x).map((id) =>
        stats?.get(id)
          ? pricedCounter(stats.get(id), live(id), start, end, fallback, priceBuckets, factor)
          : gasUsage !== null && gasUsage !== undefined && gasEntities.length === 1 ? gasUsage * fallback : null,
      );
      gasCost = sumKnown(parts);
    }
  }

  const selfConsumptionPct = solarKWh !== null && solarKWh > 0 && exportKWh !== null
    ? Math.max(0, Math.min(100, ((solarKWh - Math.min(solarKWh, exportKWh)) / solarKWh) * 100))
    : null;
  const selfSufficiencyPct = consumptionKWh !== null && consumptionKWh > 0 && importKWh !== null
    ? Math.max(0, Math.min(100, (1 - importKWh / consumptionKWh) * 100))
    : null;

  const usedStats = statDelta.size > 0;
  const usedHistory = counterIds.some((id) => !statDelta.has(id));
  const result: EnergyStats = {
    period,
    start,
    end,
    consumptionKWh,
    importKWh,
    exportKWh,
    solarKWh,
    batteryChargedKWh,
    batteryDischargedKWh,
    importCost: financials?.importCost ?? null,
    exportRevenue: financials?.exportRevenue ?? null,
    netCost: financials ? financials.importCost - financials.exportRevenue : null,
    selfConsumptionPct,
    selfSufficiencyPct,
    source: usedStats && usedHistory ? 'mixed' : usedStats ? 'statistics' : 'history',
  };
  if (gasNodes.length) {
    result.gasUsage = gasUsage ?? null;
    result.gasUnit = gasUnit;
    if (gasCost !== undefined) result.gasCost = gasCost;
  }
  return result;
}

/** Netkosten uit statistieken. Geeft null als niet alle import/export-tellers statistieken hebben. */
function statFinancials(
  hass: Hass,
  stats: Map<string, StatBucket[]> | null,
  pricing: ResolvedPricingConfig,
  importIds: readonly string[],
  exportIds: readonly string[],
  start: number,
  end: number,
  live: (id: string) => number | null,
): { importCost: number; exportRevenue: number } | null {
  if (!stats || (importIds.length === 0 && exportIds.length === 0)) return null;
  if ([...importIds, ...exportIds].some((id) => !stats.get(id))) return null;
  const prices = readPrices(pricing, hass);
  if ((importIds.length && prices.importPrice === null) || (exportIds.length && prices.exportPrice === null)) return null;
  const unitOf = (id?: string) => (id ? hass.states[id]?.attributes?.unit_of_measurement : undefined);
  const dynamic = pricing.mode === 'entities';
  const sum = (ids: readonly string[], price: number, priceEntity?: string) => ids.reduce((total, id) =>
    total + (pricedCounter(stats.get(id), live(id), start, end, price,
      dynamic && priceEntity ? stats.get(priceEntity) : undefined, priceUnitFactor(unitOf(priceEntity))) ?? 0), 0);
  return {
    importCost: importIds.length ? sum(importIds, prices.importPrice!, pricing.importPriceEntity) : 0,
    exportRevenue: exportIds.length ? sum(exportIds, prices.exportPrice!, pricing.exportPriceEntity) : 0,
  };
}

function extraCounters(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()) : [];
}

export function demoEnergyStats(period: EnergyStatsPeriod, now = Date.now()): EnergyStats {
  const factor = period === 'today' ? 1 : period === 'week' ? 4.6 : 18.2;
  const importKWh = 12.1 * factor;
  const exportKWh = 4.6 * factor;
  const solarKWh = 15.8 * factor;
  const batteryChargedKWh = 3.4 * factor;
  const batteryDischargedKWh = 2.8 * factor;
  const consumptionKWh = importKWh + solarKWh + batteryDischargedKWh - exportKWh - batteryChargedKWh;
  const { start, end } = rangeFor(period, now);
  const importCost = importKWh * 0.31;
  const exportRevenue = exportKWh * 0.09;
  return {
    period, start, end, consumptionKWh, importKWh, exportKWh, solarKWh, batteryChargedKWh, batteryDischargedKWh,
    importCost, exportRevenue, netCost: importCost - exportRevenue,
    selfConsumptionPct: ((solarKWh - Math.min(solarKWh, exportKWh)) / solarKWh) * 100,
    selfSufficiencyPct: (1 - importKWh / consumptionKWh) * 100,
    gasUsage: 3.4 * factor,
    gasUnit: 'm³',
    gasCost: 3.4 * factor * 1.35,
    source: 'statistics',
  };
}
