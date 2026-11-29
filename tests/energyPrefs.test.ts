import test from 'node:test';
import assert from 'node:assert/strict';
import { importEnergyPrefs, type EnergyPrefs } from '../src/helpers/energyPrefsHelper';
import { cheapestWindow, parsePriceForecast } from '../src/helpers/priceForecastHelper';
import { normalizeConfig } from '../src/config/CardConfig';
import type { Hass } from '../src/types/hass';

const prefs: EnergyPrefs = {
  energy_sources: [
    {
      type: 'grid',
      flow_from: [{ stat_energy_from: 'sensor.t1', entity_energy_price: 'sensor.price' }, { stat_energy_from: 'sensor.t2' }],
      flow_to: [{ stat_energy_to: 'sensor.e1' }, { stat_energy_to: 'sensor.e2' }],
    },
    { type: 'solar', stat_energy_from: 'sensor.pv_total' },
    { type: 'battery', stat_energy_from: 'sensor.bat_out', stat_energy_to: 'sensor.bat_in' },
    { type: 'gas', stat_energy_from: 'sensor.gas', number_energy_price: 1.42 },
  ],
  device_consumption: [
    { stat_consumption: 'sensor.strip', name: 'Stekkerdoos' },
    { stat_consumption: 'sensor.pc', name: 'PC', included_in_stat: 'sensor.strip' },
  ],
};

test('energy dashboard prefs become nodes, with T1/T2, gas, hierarchy and pricing', () => {
  const hass: Hass & { entities: Record<string, { device_id: string }> } = {
    states: {
      'sensor.pv_total': { state: '1', attributes: {} },
      'sensor.pv_power': { state: '1200', attributes: { device_class: 'power', unit_of_measurement: 'W' } },
    },
    entities: { 'sensor.pv_total': { device_id: 'inv' }, 'sensor.pv_power': { device_id: 'inv' } },
  };
  const result = importEnergyPrefs(prefs, [], hass, 'nl');
  assert.equal(result.added, 6);
  const grid = result.nodes.find((n) => n.type === 'grid')!;
  assert.equal(grid.energy_import_entity, 'sensor.t1');
  assert.deepEqual(grid.energy_import_entities, ['sensor.t2']);
  assert.deepEqual(grid.energy_export_entities, ['sensor.e2']);
  assert.equal(result.nodes.find((n) => n.type === 'solar')?.power_entity, 'sensor.pv_power');
  assert.equal(result.nodes.find((n) => n.type === 'gas')?.energy_total_entity, 'sensor.gas');
  assert.equal(result.nodes.find((n) => n.name === 'PC')?.connected_to, 'Stekkerdoos');
  assert.equal(result.pricing?.mode, 'entities');
  assert.equal(result.pricing?.import_price_entity, 'sensor.price');
  assert.equal(result.pricing?.gas_price, 1.42);
  // De uitkomst moet een geldige kaartconfiguratie zijn.
  assert.doesNotThrow(() => normalizeConfig({ nodes: result.nodes, pricing: result.pricing }));
});

test('import never removes or overwrites existing nodes, only fills empty fields', () => {
  const existing = [
    { id: 'net', name: 'Mijn net', type: 'grid', power_entity: 'sensor.p1_power', energy_import_entity: 'sensor.t1' },
    { id: 'tv', name: 'TV', type: 'consumer', power_entity: 'sensor.tv' },
  ];
  const result = importEnergyPrefs(prefs, existing, undefined, 'en');
  assert.ok(result.nodes.some((n) => n.id === 'tv'));
  const grid = result.nodes.find((n) => n.id === 'net')!;
  assert.equal(grid.name, 'Mijn net');
  assert.equal(grid.power_entity, 'sensor.p1_power');
  assert.equal(grid.energy_export_entity, 'sensor.e1');
  assert.equal(result.nodes.filter((n) => n.type === 'grid').length, 1);
  // Opnieuw importeren voegt niets meer toe.
  const again = importEnergyPrefs(prefs, result.nodes, undefined, 'en');
  assert.equal(again.added, 0);
  assert.equal(again.nodes.length, result.nodes.length);
});

test('price forecasts are read from Nord Pool, list and Zonneplan attributes', () => {
  const now = new Date('2026-11-29T10:30:00+01:00').getTime();
  const nordpool = parsePriceForecast({ state: '0.2', attributes: { today: Array.from({ length: 24 }, (_, i) => i / 100) } }, now);
  assert.equal(nordpool.length, 24);
  assert.equal(nordpool[5]!.v, 0.05);

  const list = parsePriceForecast({ state: '20', attributes: { unit_of_measurement: 'ct/kWh', prices_today: [
    { time: '2026-11-29T10:00:00+01:00', price: 20 }, { time: '2026-11-29T11:00:00+01:00', price: 10 },
  ] } }, now);
  assert.deepEqual(list.map((p) => p.v), [0.2, 0.1]);

  const zonneplan = parsePriceForecast({ state: '0.2', attributes: { forecast: [{ datetime: '2026-11-29T10:00:00Z', electricity_price: 2350000 }] } }, now);
  assert.equal(zonneplan[0]!.v, 0.235);
});

test('cheapestWindow finds the cheapest consecutive block from now on', () => {
  const base = new Date('2026-11-29T00:00:00+01:00').getTime();
  const pts = [0.3, 0.3, 0.1, 0.1, 0.1, 0.3, 0.05, 0.4].map((v, i) => ({ t: base + i * 3_600_000, v }));
  const best = cheapestWindow(pts, 3, base);
  assert.equal(best?.start, base + 2 * 3_600_000);
  // Vanaf 05:00 telt het blok van 02:00 niet meer mee.
  assert.equal(cheapestWindow(pts, 2, base + 5 * 3_600_000)?.start, base + 5 * 3_600_000);
});
