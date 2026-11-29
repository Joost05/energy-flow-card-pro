import type { CardConfig, DeviceGroupConfig } from '../config/CardConfig';
import type { NodeConfig } from '../models/Node';

/** Pure bewerkingen op de kaartconfiguratie voor de visuele editor. */

const sameName = (a: string | undefined, b: string | undefined): boolean =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Verwijst `ref` via de naam `name` naar `node`? Een id gaat altijd voor (zoals bij het inlezen van de YAML),
 * en bij dubbele namen wint de eerste node met die naam.
 */
function refersByName(config: CardConfig, node: NodeConfig, ref: string | undefined, name: string): boolean {
  if (!ref || !sameName(ref, name)) return false;
  const nodes = config.nodes ?? [];
  if (nodes.some((n) => n.id === ref.trim())) return false;
  return nodes.find((n) => n === node || sameName(n.name, name)) === node;
}

/** Na hernoemen: verwijzingen op de oude naam (connected_to, connections, groups) gaan naar het vaste id. */
export function replaceNameReferences(config: CardConfig, node: NodeConfig, oldName: string | undefined): void {
  const id = node.id;
  if (!id || !oldName?.trim() || oldName.trim() === node.name?.trim()) return;
  const matches = (ref: string | undefined) => refersByName(config, node, ref, oldName);
  for (const other of config.nodes ?? []) if (other !== node && matches(other.connected_to)) other.connected_to = id;
  for (const conn of config.connections ?? []) {
    if (matches(conn.from)) conn.from = id;
    if (matches(conn.to)) conn.to = id;
  }
  for (const group of config.groups ?? []) {
    if (group.members) group.members = group.members.map((ref) => (matches(ref) ? id : ref));
  }
}

/** Haalt een apparaat uit alle groepen en geeft de groepen terug die daardoor veranderd zijn. */
export function removeFromGroups(config: CardConfig, node: NodeConfig): DeviceGroupConfig[] {
  const changed: DeviceGroupConfig[] = [];
  for (const group of config.groups ?? []) {
    const members = group.members ?? [];
    const keep = members.filter((ref) => ref !== node.id && !sameName(ref, node.name));
    if (keep.length !== members.length) {
      group.members = keep;
      changed.push(group);
    }
  }
  return changed;
}

/**
 * De configuratie zoals die naar Home Assistant gaat. Groepen die in de editor bewerkt zijn en (nog) minder dan
 * twee apparaten hebben, blijven alleen in de editor staan: de kaart zou er anders op stuklopen.
 * Groepen uit de YAML die niet aangeraakt zijn, blijven ongewijzigd.
 */
export function emittableConfig(config: CardConfig, drafts: ReadonlySet<DeviceGroupConfig>): CardConfig {
  const groups = config.groups;
  if (!groups) return config;
  const keep = groups.filter((group) => !drafts.has(group) || (group.members?.length ?? 0) >= 2);
  if (keep.length === groups.length) return config;
  const result: CardConfig = { ...config, groups: keep };
  if (keep.length === 0) delete result.groups;
  return result;
}
