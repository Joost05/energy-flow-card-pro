import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig } from '../src/config/CardConfig';
import { batteryMinutesToTarget, computeFlows, computeHomeReading, readNode } from '../src/helpers/flowHelper';
import { computeDiagnostics } from '../src/helpers/diagnosticsHelper';
import { formatGasRate, formatPower, GAS_W_PER_M3H, parsePower } from '../src/helpers/stateHelper';
import { describeNode } from '../src/renderer/NodeRenderer';
import type { Hass } from '../src/types/hass';
import type { NodeReading } from '../src/helpers/flowHelper';

test('gas node type and aliases are accepted', () => {
  const cfg = normalizeConfig({ nodes: [{ name: 'Gas', type: 'aardgas', energy_total_entity: 'sensor.gas' }] });
  const gas = cfg.nodes.find((n) => n.type === 'gas');
  assert.ok(gas);
  assert.equal(gas.role, 'source');
  assert.ok(cfg.connections.some((c) => c.from === gas.id && c.to === 'home'));
});

test('gas flow units become thermal watts and are shown again as m³/h', () => {
  assert.equal(parsePower('1', 'm³/h'), GAS_W_PER_M3H);
  assert.equal(parsePower('60', 'L/min'), GAS_W_PER_M3H * 3.6);
  assert.equal(formatGasRate(GAS_W_PER_M3H * 1.25), '1.25 m³/h');
  assert.equal(formatPower(GAS_W_PER_M3H / 2, 'gas'), '0.5 m³/h');
});

test('gas is not counted in the electrical Home balance', () => {
  const cfg = normalizeConfig({
    nodes: [
      { name: 'Net', type: 'grid', power_entity: 'sensor.grid' },
      { name: 'Gas', type: 'gas', power_entity: 'sensor.gas_flow' },
    ],
  });
  const hass: Hass = {
    states: {
      'sensor.grid': { state: '800', attributes: { unit_of_measurement: 'W' } },
      'sensor.gas_flow': { state: '1.2', attributes: { unit_of_measurement: 'm³/h' } },
    },
  };
  const readings = new Map<string, NodeReading>();
  for (const node of cfg.nodes) if (node.role !== 'home') readings.set(node.id, readNode(node, hass));
  const flows = computeFlows(cfg.nodes, cfg.connections, readings, hass);
  const home = cfg.nodes.find((n) => n.role === 'home')!;
  assert.equal(computeHomeReading(home, cfg.nodes, cfg.connections, flows).watts, 800);
  const gas = cfg.nodes.find((n) => n.type === 'gas')!;
  assert.equal(describeNode(gas, readings.get(gas.id)!, { powerFormat: 'w' }).valueText, '1.2 m³/h');
});

test('a gas meter without flow sensor is not reported as missing or stale', () => {
  const cfg = normalizeConfig({ nodes: [{ name: 'Gas', type: 'gas', energy_total_entity: 'sensor.gas' }] });
  const hass: Hass = {
    states: { 'sensor.gas': { state: '812.4', attributes: { unit_of_measurement: 'm³' }, last_updated: '2026-01-01T00:00:00Z' } },
  };
  const report = computeDiagnostics(cfg.nodes, cfg.connections, new Map(), new Map(), hass, {}, Date.parse('2026-06-01T00:00:00Z'));
  const gas = cfg.nodes.find((n) => n.type === 'gas')!;
  assert.deepEqual(report.byNode.get(gas.id) ?? [], []);
});

test('warning_power and home_warning_power raise a diagnostic above the limit', () => {
  const cfg = normalizeConfig({
    home_warning_power: 5000,
    nodes: [{ name: 'Laadpaal', type: 'ev_charger', power_entity: 'sensor.ev', warning_power: 3000 }],
  });
  const ev = cfg.nodes.find((n) => n.type === 'ev_charger')!;
  const readings = new Map<string, NodeReading>([
    [ev.id, { status: 'valid' as never, watts: 3600, charging: true }],
    ['home', { status: 'valid' as never, watts: 6100, charging: false }],
  ]);
  const report = computeDiagnostics(cfg.nodes, cfg.connections, readings, new Map(), undefined);
  assert.ok(report.byNode.get(ev.id)?.some((i) => i.code === 'power_above_threshold' && i.watts === 3600));
  assert.ok(report.byNode.get('home')?.some((i) => i.code === 'power_above_threshold'));
});

test('invalid warning_power is rejected', () => {
  assert.throws(() => normalizeConfig({ nodes: [{ name: 'X', type: 'consumer', warning_power: -1 }] }));
});

test('battery time to full/empty uses capacity, SOC and current power', () => {
  // 10 kWh, 50% → 100% bij 2500 W laden = 5 kWh / 2,5 kW = 2 uur.
  assert.equal(batteryMinutesToTarget(-2500, 50, { capacity_kwh: 10 }), 120);
  // Ontladen tot min_soc 10%: 40% van 10 kWh = 4 kWh bij 1000 W = 4 uur.
  assert.equal(batteryMinutesToTarget(1000, 50, { capacity_kwh: 10, min_soc: 10 }), 240);
  assert.equal(batteryMinutesToTarget(5, 50, { capacity_kwh: 10 }), null);
  assert.equal(batteryMinutesToTarget(-2500, 50, {}), null);
});
