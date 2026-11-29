import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, type CardConfig, type DeviceGroupConfig } from '../src/config/CardConfig';
import { emittableConfig, removeFromGroups, replaceNameReferences } from '../src/helpers/editorConfig';
import { fetchEnergyStats } from '../src/helpers/energyStatsHelper';
import { counterDelta, pricedCounter } from '../src/helpers/statisticsHelper';
import type { Hass } from '../src/types/hass';

for (const [unit, factor] of [['Wh', 1000], ['kWh', 1], ['MWh', 0.001]] as const) {
  test(`statistics: live tail of a ${unit} counter is converted exactly once`, async () => {
    const start = new Date(2026, 8, 19).getTime();
    const now = start + 12 * 3_600_000;
    const cfg = normalizeConfig({ nodes: [{ name: 'Net', type: 'grid', energy_import_entity: 'sensor.imp' }] });
    // 1000 kWh according to the statistics, the live sensor is 2 kWh further.
    const hass: Hass = {
      states: { 'sensor.imp': { state: String(1002 * factor), attributes: { unit_of_measurement: unit } } },
      callWS: async <T>() => ({ 'sensor.imp': [{ start, end: start + 3_600_000, change: 5, state: 1000 }] }) as T,
    };
    const stats = await fetchEnergyStats(hass, cfg, 'today', cfg.pricing, now);
    assert.ok(Math.abs(stats!.importKWh! - 7) < 1e-6, `got ${stats!.importKWh}`);
  });
}

test('a counter that dips slightly is not treated as a reset', () => {
  const buckets = [{ start: 0, end: 10, change: 1, mean: null, state: 12345.61 }];
  assert.equal(counterDelta(buckets, 12345.6, 0, 100), 1);
  assert.equal(pricedCounter(buckets, 12345.6, 0, 100, 0.5), 0.5);
});

test('a counter that drops back to zero is still a reset', () => {
  const buckets = [{ start: 0, end: 10, change: 1, mean: null, state: 20 }];
  assert.equal(counterDelta(buckets, 3, 0, 100), 4);
  assert.equal(pricedCounter(buckets, 3, 0, 100, 0.5), 2);
});

test('normalizeConfig does not mutate the caller configuration', () => {
  const raw = Object.freeze({
    home_power_entity: 'sensor.home',
    home_warning_power: 5000,
    nodes: Object.freeze([Object.freeze({ type: 'home' }), Object.freeze({ name: 'Net', type: 'grid' })]),
  });
  const cfg = normalizeConfig(raw);
  assert.equal(cfg.nodes[0]!.config.power_entity, 'sensor.home');
  assert.equal(cfg.nodes[0]!.config.warning_power, 5000);
});

function sample(): CardConfig {
  return {
    type: 'custom:energy-flow-card-pro',
    nodes: [
      { id: 'desk', name: 'Bureau', type: 'consumer' },
      { id: 'pc', name: 'PC', type: 'consumer', connected_to: 'bureau' },
      { id: 'tv', name: 'TV', type: 'consumer' },
      { id: 'fan', name: 'Fan', type: 'consumer' },
    ],
    connections: [{ from: 'home', to: 'Bureau' }, { from: 'Bureau', to: 'PC' }],
    groups: [{ name: 'G', members: ['TV', 'fan'] }],
  };
}

test('renaming a device keeps name references working', () => {
  const config = sample();
  const [desk, , tv] = config.nodes!;
  desk!.name = 'Desk';
  replaceNameReferences(config, desk!, 'Bureau');
  tv!.name = 'Television';
  replaceNameReferences(config, tv!, 'TV');
  assert.equal(config.nodes![1]!.connected_to, 'desk');
  assert.deepEqual(config.connections, [{ from: 'home', to: 'desk' }, { from: 'desk', to: 'PC' }]);
  assert.deepEqual(config.groups![0]!.members, ['tv', 'fan']);
  assert.doesNotThrow(() => normalizeConfig(config));
});

test('removing a group member never leaves an invalid configuration behind', () => {
  const config = sample();
  const tv = config.nodes![2]!;
  const drafts = new Set<DeviceGroupConfig>(removeFromGroups(config, tv));
  config.nodes!.splice(2, 1);
  const out = emittableConfig(config, drafts);
  assert.equal(out.groups, undefined);
  assert.equal(config.groups!.length, 1, 'draft stays in the editor');
  assert.doesNotThrow(() => normalizeConfig(out));
});

test('a new empty group stays a draft; untouched YAML groups are kept', () => {
  const config = sample();
  const draft: DeviceGroupConfig = { name: 'New', members: [] };
  config.groups!.push(draft);
  assert.deepEqual(emittableConfig(config, new Set([draft])).groups, [config.groups![0]]);
  assert.equal(emittableConfig(config, new Set()), config);
});
