import type { Connection } from '../models/Connection';
import type { EnergyNode } from '../models/Node';
import type { Hass } from '../types/hass';
import { EntityStatus } from '../types/EntityStatus';
import type { NodeReading } from './flowHelper';

export type DiagnosticSeverity = 'info' | 'warning' | 'error';

export interface DiagnosticItem {
  code: string;
  severity: DiagnosticSeverity;
  /** i18n key for the short diagnostic label. */
  labelKey: string;
  /** Optional entity or other detail used by the popup. */
  detail?: string;
  /** Optional numeric value in watts. */
  watts?: number;
  /** Optional age in minutes for stale entities. */
  minutes?: number;
  /** Source node ids when this item summarizes issues deeper in a consumer branch. */
  descendantIds?: string[];
}

export interface DiagnosticReport {
  byNode: Map<string, DiagnosticItem[]>;
  /** Difference between measured Home power and the source-side energy balance. */
  balanceDifferenceWatts: number | null;
  /** Home power that is not represented by explicitly configured consumer nodes. */
  unmeteredConsumptionWatts: number | null;
}

export interface DiagnosticOptions {
  staleMinutes?: number;
  balanceToleranceWatts?: number;
}

const DEFAULT_STALE_MINUTES = 15;
const DEFAULT_BALANCE_TOLERANCE_WATTS = 100;

function add(map: Map<string, DiagnosticItem[]>, id: string, item: DiagnosticItem): void {
  map.set(id, [...(map.get(id) ?? []), item]);
}

function primaryPowerEntities(node: EnergyNode): string[] {
  if (node.groupMembers?.length) return [];
  if (node.type === 'battery' && node.config.charge_power_entity && node.config.discharge_power_entity) {
    return [node.config.charge_power_entity, node.config.discharge_power_entity];
  }
  const id = node.config.power_entity ?? node.config.production_entity;
  if (!id && node.type === 'gas' && node.config.energy_total_entity) return [node.config.energy_total_entity];
  return id ? [id] : [];
}

function entityAgeMinutes(hass: Hass, entityId: string, now: number): number | null {
  const entity = hass.states[entityId];
  if (!entity) return null;
  const stamp = entity.last_updated ?? entity.last_changed;
  if (!stamp) return null;
  const ms = Date.parse(stamp);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, (now - ms) / 60_000);
}


function propagateDescendantIssues(
  nodes: readonly EnergyNode[],
  connections: readonly Connection[],
  byNode: Map<string, DiagnosticItem[]>,
): void {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const sources = [...byNode.entries()]
    .filter(([, items]) => items.some((item) => item.severity === 'warning' || item.severity === 'error'))
    .map(([id]) => id);
  const affected = new Map<string, Set<string>>();

  for (const sourceId of sources) {
    let currentId = sourceId;
    const seen = new Set<string>([sourceId]);
    while (true) {
      const incoming = connections.find((c) => c.to === currentId);
      if (!incoming || seen.has(incoming.from)) break;
      seen.add(incoming.from);
      const parent = byId.get(incoming.from);
      if (!parent || (parent.role !== 'consumer' && parent.role !== 'home' && parent.type !== 'backup')) break;
      const set = affected.get(parent.id) ?? new Set<string>();
      set.add(sourceId);
      affected.set(parent.id, set);
      currentId = parent.id;
    }
  }

  for (const [ancestorId, sourceIds] of affected) {
    const ids = [...sourceIds].filter((id) => id !== ancestorId);
    if (!ids.length) continue;
    add(byNode, ancestorId, {
      code: 'descendant_issue',
      severity: 'warning',
      labelKey: 'diag_descendant_issue',
      descendantIds: ids,
    });
  }
}

function sourceBalanceAtHome(
  homeId: string,
  nodes: readonly EnergyNode[],
  connections: readonly Connection[],
  flows: ReadonlyMap<string, number | null>,
): { value: number; known: number; total: number } {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let value = 0;
  let known = 0;
  let total = 0;
  for (const conn of connections) {
    if (conn.from !== homeId && conn.to !== homeId) continue;
    const otherId = conn.from === homeId ? conn.to : conn.from;
    const other = byId.get(otherId);
    if (!other || other.role === 'consumer' || other.type === 'gas') continue;
    total++;
    const flow = flows.get(conn.id);
    if (flow === null || flow === undefined) continue;
    known++;
    value += conn.to === homeId ? flow : -flow;
  }
  return { value, known, total };
}

/**
 * Lightweight live diagnostics. It deliberately avoids guessing electrical faults: it only reports
 * sensor health, a measurable Home/source mismatch and how much Home load is not represented by
 * explicitly configured consumer nodes.
 */
export function computeDiagnostics(
  nodes: readonly EnergyNode[],
  connections: readonly Connection[],
  readings: ReadonlyMap<string, NodeReading>,
  sourceFlows: ReadonlyMap<string, number | null>,
  hass: Hass | undefined,
  options: DiagnosticOptions = {},
  now = Date.now(),
): DiagnosticReport {
  const byNode = new Map<string, DiagnosticItem[]>();
  const staleMinutes = options.staleMinutes ?? DEFAULT_STALE_MINUTES;
  const balanceTolerance = options.balanceToleranceWatts ?? DEFAULT_BALANCE_TOLERANCE_WATTS;

  if (hass) {
    for (const node of nodes) {
      const primary = primaryPowerEntities(node);
      if (node.role !== 'home' && node.type !== 'backup' && !node.groupMembers?.length && primary.length === 0) {
        add(byNode, node.id, { code: 'sensor_not_configured', severity: 'warning', labelKey: 'diag_sensor_not_configured' });
      }
      for (const entityId of primary) {
        const entity = hass.states[entityId];
        if (!entity) {
          add(byNode, node.id, { code: 'sensor_missing', severity: 'error', labelKey: 'diag_sensor_missing', detail: entityId });
          continue;
        }
        if (entity.state === 'unavailable') {
          add(byNode, node.id, { code: 'sensor_unavailable', severity: 'error', labelKey: 'diag_sensor_unavailable', detail: entityId });
          continue;
        }
        if (entity.state === 'unknown') {
          add(byNode, node.id, { code: 'sensor_unknown', severity: 'warning', labelKey: 'diag_sensor_unknown', detail: entityId });
          continue;
        }
        const age = entityAgeMinutes(hass, entityId, now);
        // Een gasmeter verandert niet zolang er geen gas wordt gebruikt; dat is geen verouderde sensor.
        if (age !== null && age > staleMinutes && node.type !== 'gas') {
          add(byNode, node.id, { code: 'sensor_stale', severity: 'warning', labelKey: 'diag_sensor_stale', detail: entityId, minutes: age });
        }
      }
    }
  }

  const home = nodes.find((node) => node.role === 'home');
  let balanceDifferenceWatts: number | null = null;
  let unmeteredConsumptionWatts: number | null = null;

  if (home) {
    const homeReading = readings.get(home.id);
    const measuredHome = !!home.config.power_entity;
    if (homeReading?.watts !== null && homeReading?.watts !== undefined) {
      // Only call this a true balance diagnostic when Home is independently measured.
      if (measuredHome) {
        const source = sourceBalanceAtHome(home.id, nodes, connections, sourceFlows);
        if (source.total > 0 && source.known === source.total) {
          balanceDifferenceWatts = homeReading.watts - Math.max(0, source.value);
          if (Math.abs(balanceDifferenceWatts) > balanceTolerance) {
            add(byNode, home.id, {
              code: 'balance_mismatch',
              severity: 'warning',
              labelKey: 'diag_balance_difference',
              watts: balanceDifferenceWatts,
            });
          }
        }
      }

      // Sum only consumer branches connected directly to Home. Children behind another measured consumer
      // are a breakdown of that parent and must not be counted twice. Backup is an aggregate and excluded.
      const directConsumerIds = new Set(
        connections
          .filter((c) => c.from === home.id)
          .map((c) => c.to),
      );
      let consumerTotal = 0;
      let knownConsumers = 0;
      for (const node of nodes) {
        if (node.role !== 'consumer' || node.type === 'backup' || !directConsumerIds.has(node.id)) continue;
        const reading = readings.get(node.id);
        if (!reading || reading.watts === null) continue;
        knownConsumers++;
        consumerTotal += Math.max(0, reading.watts);
      }
      if (knownConsumers > 0) {
        unmeteredConsumptionWatts = homeReading.watts - consumerTotal;
        if (unmeteredConsumptionWatts < -balanceTolerance) {
          add(byNode, home.id, {
            code: 'consumers_exceed_home',
            severity: 'warning',
            labelKey: 'diag_consumers_exceed_home',
            watts: -unmeteredConsumptionWatts,
          });
        }
      }
    }
  }

  // Ingestelde vermogensdrempel (bijvoorbeeld hoofdzekering of laadpaal): waarschuwing boven de grens.
  for (const node of nodes) {
    const limit = Number(node.config.warning_power);
    if (!Number.isFinite(limit) || limit <= 0) continue;
    const watts = readings.get(node.id)?.watts;
    if (watts === null || watts === undefined || Math.abs(watts) <= limit) continue;
    add(byNode, node.id, { code: 'power_above_threshold', severity: 'warning', labelKey: 'diag_power_above_threshold', watts: Math.abs(watts) });
  }

  propagateDescendantIssues(nodes, connections, byNode);
  return { byNode, balanceDifferenceWatts, unmeteredConsumptionWatts };
}

/**
 * Returns the diagnostic severity that should be shown as a badge for the current visible graph.
 * Direct issues stay on their own node. A propagated child issue is shown only on the nearest
 * visible ancestor of the actual problem, preventing duplicate badges up the whole branch.
 */
export function visibleDiagnosticSeverity(
  nodeId: string,
  visibleNodeIds: ReadonlySet<string>,
  nodes: readonly EnergyNode[],
  connections: readonly Connection[],
  byNode: ReadonlyMap<string, readonly DiagnosticItem[]>,
): DiagnosticSeverity | undefined {
  const items = byNode.get(nodeId) ?? [];
  const visibleItems: DiagnosticItem[] = items.filter((item) => item.code !== 'descendant_issue');
  const byId = new Map(nodes.map((node) => [node.id, node]));

  for (const item of items) {
    if (item.code !== 'descendant_issue' || !item.descendantIds?.length) continue;
    const appliesHere = item.descendantIds.some((sourceId) => {
      if (visibleNodeIds.has(sourceId)) return false;
      let currentId = sourceId;
      const seen = new Set<string>([sourceId]);
      while (true) {
        const incoming = connections.find((connection) => connection.to === currentId);
        if (!incoming || seen.has(incoming.from)) return false;
        seen.add(incoming.from);
        const parent = byId.get(incoming.from);
        if (!parent || (parent.role !== 'consumer' && parent.role !== 'home' && parent.type !== 'backup')) return false;
        if (visibleNodeIds.has(parent.id)) return parent.id === nodeId;
        currentId = parent.id;
      }
    });
    if (appliesHere) visibleItems.push(item);
  }

  return highestSeverity(visibleItems);
}

export function highestSeverity(items: readonly DiagnosticItem[] | undefined): DiagnosticSeverity | undefined {
  if (!items?.length) return undefined;
  if (items.some((item) => item.severity === 'error')) return 'error';
  if (items.some((item) => item.severity === 'warning')) return 'warning';
  return 'info';
}
