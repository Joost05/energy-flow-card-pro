import type { PricingConfig } from '../config/CardConfig';
import type { NodeConfig } from '../models/Node';
import { normalizeType } from '../types/NodeType';
import type { Hass } from '../types/hass';

/**
 * Zet de instellingen van het Home Assistant-energiedashboard (`energy/get_prefs`) om naar
 * kaartnodes. Bestaande nodes worden nooit verwijderd of overschreven: alleen wat nog ontbreekt
 * wordt voorgesteld, en bij bestaande nodes worden alleen lege velden aangevuld.
 */

interface FlowFrom { stat_energy_from?: string; entity_energy_price?: string | null; number_energy_price?: number | null }
interface FlowTo { stat_energy_to?: string; entity_energy_price?: string | null; number_energy_price?: number | null }
interface PowerConfig { stat_rate?: string }

export interface EnergySource {
  type?: string;
  flow_from?: FlowFrom[];
  flow_to?: FlowTo[];
  stat_energy_from?: string;
  stat_energy_to?: string;
  stat_rate?: string;
  power?: PowerConfig[] | PowerConfig;
  entity_energy_price?: string | null;
  number_energy_price?: number | null;
}

export interface DeviceConsumption {
  stat_consumption?: string;
  stat_rate?: string;
  name?: string;
  included_in_stat?: string;
}

export interface EnergyPrefs {
  energy_sources?: EnergySource[];
  device_consumption?: DeviceConsumption[];
}

export interface EnergyImport {
  nodes: NodeConfig[];
  pricing?: PricingConfig;
  /** Aantal nieuw toegevoegde nodes. */
  added: number;
  /** Aantal bestaande nodes waarvan lege velden zijn aangevuld. */
  updated: number;
}

type FrontendHass = Hass & {
  entities?: Record<string, { device_id?: string | null }>;
};

/** Zoekt een vermogenssensor (W/kW) op hetzelfde apparaat als de energieteller. */
export function guessPowerEntity(hass: Hass | undefined, energyEntity: string | undefined): string | undefined {
  if (!hass || !energyEntity) return undefined;
  const registry = (hass as FrontendHass).entities;
  const deviceId = registry?.[energyEntity]?.device_id;
  if (!registry || !deviceId) return undefined;
  const candidates = Object.entries(registry)
    .filter(([id, entry]) => entry?.device_id === deviceId && id.startsWith('sensor.'))
    .map(([id]) => id)
    .filter((id) => {
      const attrs = hass.states[id]?.attributes;
      const unit = String(attrs?.unit_of_measurement ?? '').toLowerCase();
      return attrs?.device_class === 'power' || unit === 'w' || unit === 'kw';
    });
  // Voorkeur voor een sensor zonder "l1/l2/l3" of "phase" in de naam: dat is meestal het totaal.
  return candidates.find((id) => !/(_l[123]\b|_l[123]_|phase|fase)/.test(id)) ?? candidates[0];
}

function friendly(hass: Hass | undefined, id: string | undefined, fallback: string): string {
  const name = id ? hass?.states[id]?.attributes?.friendly_name : undefined;
  return typeof name === 'string' && name.trim() ? name.trim() : fallback;
}

function powerOf(source: EnergySource | DeviceConsumption): string | undefined {
  if (source.stat_rate) return source.stat_rate;
  const power = (source as EnergySource).power;
  if (Array.isArray(power)) return power.find((p) => p?.stat_rate)?.stat_rate;
  return power?.stat_rate;
}

const NAMES = {
  nl: { grid: 'Net', solar: 'Zonnepanelen', battery: 'Batterij', gas: 'Gas' },
  en: { grid: 'Grid', solar: 'Solar', battery: 'Battery', gas: 'Gas' },
};

export function importEnergyPrefs(prefs: EnergyPrefs, existing: readonly NodeConfig[], hass?: Hass, language?: string): EnergyImport {
  const names = (language ?? '').toLowerCase().startsWith('nl') ? NAMES.nl : NAMES.en;
  const nodes = existing.map((n) => ({ ...n }));
  let added = 0;
  let updated = 0;
  let pricing: PricingConfig | undefined;

  const usedEntities = new Set<string>();
  for (const n of nodes) {
    for (const value of Object.values(n)) if (typeof value === 'string' && value.includes('.')) usedEntities.add(value);
    for (const list of [n.energy_import_entities, n.energy_export_entities]) for (const id of list ?? []) usedEntities.add(id);
  }

  /** Vult lege velden van een bestaande node aan; geeft true als er iets veranderde. */
  const fill = (node: NodeConfig, fields: Partial<NodeConfig>): boolean => {
    let changed = false;
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) continue;
      const record = node as unknown as Record<string, unknown>;
      if (record[key] === undefined || record[key] === '') {
        record[key] = value;
        changed = true;
      }
    }
    return changed;
  };

  const addOrFill = (type: string, matchEntity: string | undefined, fields: Partial<NodeConfig>, name: string): void => {
    if (matchEntity && usedEntities.has(matchEntity)) {
      const node = nodes.find((n) => Object.values(n).includes(matchEntity));
      if (node && fill(node, fields)) updated++;
      return;
    }
    // Maar één net- en één gasnode: vul een bestaande node van dat type aan in plaats van een tweede te maken.
    if (type === 'grid' || type === 'gas') {
      const same = nodes.find((n) => normalizeType(n.type) === type);
      if (same) {
        if (fill(same, fields)) updated++;
        return;
      }
    }
    const node = clean({ name, type, ...fields }) as unknown as NodeConfig;
    nodes.push(node);
    for (const value of Object.values(node)) if (typeof value === 'string' && value.includes('.')) usedEntities.add(value);
    added++;
  };

  for (const source of prefs.energy_sources ?? []) {
    switch (source.type) {
      case 'grid': {
        const imports = (source.flow_from ?? []).map((f) => f.stat_energy_from).filter((x): x is string => !!x);
        const exports = (source.flow_to ?? []).map((f) => f.stat_energy_to).filter((x): x is string => !!x);
        if (source.stat_energy_from) imports.unshift(source.stat_energy_from);
        if (source.stat_energy_to) exports.unshift(source.stat_energy_to);
        addOrFill('grid', imports[0] ?? exports[0], {
          power_entity: powerOf(source) ?? guessPowerEntity(hass, imports[0]),
          energy_import_entity: imports[0],
          energy_export_entity: exports[0],
          energy_import_entities: imports.slice(1),
          energy_export_entities: exports.slice(1),
        }, names.grid);
        const from = source.flow_from?.[0];
        const to = source.flow_to?.[0];
        if (from?.entity_energy_price || to?.entity_energy_price) {
          pricing = { mode: 'entities', import_price_entity: from?.entity_energy_price ?? undefined, export_price_entity: to?.entity_energy_price ?? undefined };
        } else if (typeof from?.number_energy_price === 'number') {
          pricing = { mode: 'fixed', import_price: from.number_energy_price, export_price: typeof to?.number_energy_price === 'number' ? to.number_energy_price : undefined };
        }
        break;
      }
      case 'solar':
        addOrFill('solar', source.stat_energy_from, {
          power_entity: powerOf(source) ?? guessPowerEntity(hass, source.stat_energy_from),
          energy_total_entity: source.stat_energy_from,
        }, names.solar);
        break;
      case 'battery':
        addOrFill('battery', source.stat_energy_from ?? source.stat_energy_to, {
          power_entity: powerOf(source) ?? guessPowerEntity(hass, source.stat_energy_from),
          energy_discharged_entity: source.stat_energy_from,
          energy_charged_entity: source.stat_energy_to,
        }, names.battery);
        break;
      case 'gas': {
        addOrFill('gas', source.stat_energy_from, {
          power_entity: powerOf(source),
          energy_total_entity: source.stat_energy_from,
        }, names.gas);
        if (source.entity_energy_price) pricing = { ...(pricing ?? { mode: 'fixed' }), gas_price_entity: source.entity_energy_price };
        else if (typeof source.number_energy_price === 'number') pricing = { ...(pricing ?? { mode: 'fixed' }), gas_price: source.number_energy_price };
        break;
      }
      default:
        break;
    }
  }

  // Apparaten: `included_in_stat` wordt de hiërarchie (stekkerdoos → pc).
  const devices = prefs.device_consumption ?? [];
  const nameFor = (d: DeviceConsumption) => d.name?.trim() || friendly(hass, d.stat_consumption, d.stat_consumption ?? 'Device');
  for (const device of devices) {
    if (!device.stat_consumption) continue;
    addOrFill('consumer', device.stat_consumption, {
      power_entity: powerOf(device) ?? guessPowerEntity(hass, device.stat_consumption),
      energy_total_entity: device.stat_consumption,
    }, nameFor(device));
  }
  // Tweede ronde: koppel apparaten aan hun bovenliggende meter, via de node die die teller gebruikt.
  for (const device of devices) {
    if (!device.stat_consumption || !device.included_in_stat) continue;
    const child = nodes.find((n) => n.energy_total_entity === device.stat_consumption);
    const parent = nodes.find((n) => n.energy_total_entity === device.included_in_stat);
    if (!child || !parent || child === parent || child.connected_to) continue;
    child.connected_to = parent.id ?? parent.name;
  }

  return { nodes, pricing: pricing ? clean(pricing) as PricingConfig : undefined, added, updated };
}

/** Haalt lege waarden (undefined, null, lege lijsten) weg, zodat de YAML schoon blijft. */
function clean<T extends object>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (v === undefined || v === null || (Array.isArray(v) && v.length === 0)) continue;
    out[key] = v;
  }
  return out as T;
}
