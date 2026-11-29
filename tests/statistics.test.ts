import test from 'node:test';
import assert from 'node:assert/strict';
import { counterDelta, pricedCounter, toStatUnit, type StatBucket } from '../src/helpers/statisticsHelper';
import { fetchEnergyStats } from '../src/helpers/energyStatsHelper';
import { normalizeConfig } from '../src/config/CardConfig';
import type { Hass } from '../src/types/hass';

const H = 3_600_000;

function buckets(start: number, changes: number[], firstState: number): StatBucket[] {
  let state = firstState;
  return changes.map((change, i) => {
    state += change;
    return { start: start + i * H, end: start + (i + 1) * H, change, mean: null, state };
  });
}

test('counterDelta sums statistic changes and adds the live tail since the last bucket', () => {
  const start = Date.UTC(2026, 10, 1);
  const b = buckets(start, [1, 2, 3], 100); // eindstaat 106 na 3 uur
  assert.equal(counterDelta(b, 106.5, start, start + 3.5 * H), 6.5);
  // Buckets buiten het bereik tellen niet mee.
  assert.equal(counterDelta(b, null, start + H, start + 3 * H), 5);
  assert.equal(counterDelta([], 5, start, start + H), null);
});

test('counterDelta treats a lower live value as a daily counter reset', () => {
  const start = Date.UTC(2026, 10, 1);
  const b = buckets(start, [2], 10); // staat 12
  assert.equal(counterDelta(b, 0.4, start, start + 2 * H), 2.4);
});

test('pricedCounter applies hourly mean prices and falls back to the current price', () => {
  const start = Date.UTC(2026, 10, 1);
  const energy = buckets(start, [1, 1], 0);
  const prices: StatBucket[] = [{ start, end: start + H, change: null, mean: 0.1, state: null }];
  // Uur 1: 1 kWh × 0,10; uur 2 zonder prijsstatistiek: 1 kWh × 0,30.
  assert.equal(Math.round(pricedCounter(energy, null, start, start + 2 * H, 0.3, prices)! * 1000) / 1000, 0.4);
  // Prijs in ct/kWh wordt met de factor omgerekend.
  const ct: StatBucket[] = [{ start, end: start + H, change: null, mean: 20, state: null }];
  assert.equal(Math.round(pricedCounter(energy, null, start, start + H, 0.3, ct, 0.01)! * 1000) / 1000, 0.2);
});

test('toStatUnit converts energy and volume units to kWh and m³', () => {
  assert.equal(toStatUnit(1500, 'Wh'), 1.5);
  assert.equal(toStatUnit(2500, 'L'), 2.5);
  assert.equal(toStatUnit(3, 'm³'), 3);
});

test('monthly stats come from recorder statistics, including T1/T2 counters and gas', async () => {
  // Lokale tijd: de kaart rekent "deze maand" vanaf lokale middernacht, ongeacht de tijdzone van de testmachine.
  const now = new Date(2026, 10, 20, 12).getTime();
  const monthStart = new Date(2026, 10, 1).getTime();
  const cfg = normalizeConfig({
    type: 'custom:energy-flow-card-pro',
    pricing: { mode: 'fixed', import_price: 0.3, export_price: 0.1, gas_price: 1.5 },
    nodes: [
      { name: 'Net', type: 'grid', energy_import_entity: 'sensor.t1', energy_import_entities: ['sensor.t2'], energy_export_entity: 'sensor.exp' },
      { name: 'Gas', type: 'gas', energy_total_entity: 'sensor.gas' },
    ],
  });
  const states = {
    'sensor.t1': { state: '1010', attributes: { unit_of_measurement: 'kWh' } },
    'sensor.t2': { state: '2020', attributes: { unit_of_measurement: 'kWh' } },
    'sensor.exp': { state: '505', attributes: { unit_of_measurement: 'kWh' } },
    'sensor.gas': { state: '812', attributes: { unit_of_measurement: 'm³' } },
  };
  let wsMessage: Record<string, unknown> | undefined;
  let historyCalled = false;
  const hass: Hass = {
    states,
    callApi: async () => { historyCalled = true; return []; },
    callWS: async (msg) => {
      wsMessage = msg;
      // Eén bucket per teller met de volledige maandverandering; de eindstaat is gelijk aan live.
      const mk = (change: number, state: number) => [{ start: monthStart, end: now, change, state }];
      return {
        'sensor.t1': mk(10, 1010),
        'sensor.t2': mk(20, 2020),
        'sensor.exp': mk(5, 505),
        'sensor.gas': mk(12, 812),
      } as never;
    },
  };
  const stats = await fetchEnergyStats(hass, cfg, 'month', cfg.pricing, now);
  assert.ok(stats);
  assert.equal(wsMessage?.type, 'recorder/statistics_during_period');
  assert.equal(wsMessage?.period, 'hour');
  assert.equal(historyCalled, false, 'no raw history needed when statistics exist');
  assert.equal(stats.importKWh, 30);
  assert.equal(stats.exportKWh, 5);
  assert.equal(stats.source, 'statistics');
  assert.equal(Math.round(stats.importCost! * 100) / 100, 9);
  assert.equal(Math.round(stats.exportRevenue! * 100) / 100, 0.5);
  assert.equal(stats.gasUsage, 12);
  assert.equal(stats.gasUnit, 'm³');
  assert.equal(Math.round(stats.gasCost! * 100) / 100, 18);
});

test('stats fall back to raw history for counters without statistics', async () => {
  const now = new Date(2026, 10, 20, 12).getTime();
  const start = new Date(2026, 10, 20).getTime();
  const cfg = normalizeConfig({
    type: 'custom:energy-flow-card-pro',
    nodes: [{ name: 'Net', type: 'grid', energy_import_entity: 'sensor.imp', energy_export_entity: 'sensor.exp' }],
  });
  const hass: Hass = {
    states: {
      'sensor.imp': { state: '110', attributes: { unit_of_measurement: 'kWh' } },
      'sensor.exp': { state: '52', attributes: { unit_of_measurement: 'kWh' } },
    },
    callWS: async () => ({ 'sensor.imp': [{ start, end: now, change: 10, state: 110 }] }) as never,
    callApi: async () => [[
      { entity_id: 'sensor.exp', state: '50', last_changed: new Date(start).toISOString() },
      { state: '52', last_changed: new Date(now).toISOString() },
    ]] as never,
  };
  const stats = await fetchEnergyStats(hass, cfg, 'today', cfg.pricing, now);
  assert.ok(stats);
  assert.equal(stats.importKWh, 10);
  assert.equal(stats.exportKWh, 2);
  assert.equal(stats.source, 'mixed');
});
