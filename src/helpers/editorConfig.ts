import type { CardConfig, DeviceGroupConfig } from '../config/CardConfig';
import type { NodeConfig } from '../models/Node';

/** Pure operations on the card configuration for the visual editor. */

const sameName = (a: string | undefined, b: string | undefined): boolean =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Does `ref` point to `node` through the name `name`? An id always wins (as when reading the YAML),
 * and with duplicate names the first node with that name wins.
 */
function refersByName(config: CardConfig, node: NodeConfig, ref: string | undefined, name: string): boolean {
  if (!ref || !sameName(ref, name)) return false;
  const nodes = config.nodes ?? [];
  if (nodes.some((n) => n.id === ref.trim())) return false;
  return nodes.find((n) => n === node || sameName(n.name, name)) === node;
}

/** After a rename: references to the old name (connected_to, connections, groups) move to the stable id. */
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

/** Removes a device from all groups and returns the groups that changed because of it. */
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
 * The configuration as sent to Home Assistant. Groups edited in the editor that (still) have fewer than
 * two devices stay in the editor only: the card would fail on them otherwise.
 * Untouched groups from the YAML are left as they are.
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
