import type { HistoryPoint } from '../helpers/historyHelper';
import type { EnergyStatsPeriod } from '../helpers/energyStatsHelper';
import { t } from '../helpers/i18n';
import { formatPower, PowerFormat } from '../helpers/stateHelper';
import type { PricePoint } from '../helpers/priceForecastHelper';
import { formatCurrency } from '../helpers/pricingHelper';
import type { EntityStatus } from '../types/EntityStatus';
import { html, svg } from './dom';

export type HistoryState =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'ready'; points: HistoryPoint[]; start: number; end: number };

export interface PopupRow {
  label: string;
  value: string;
}

export interface DiagnosticPopupModel {
  severity: 'ok' | 'info' | 'warning' | 'error';
  rows: PopupRow[];
  message?: string;
}

export interface PhaseGraphSeries {
  label: 'L1' | 'L2' | 'L3';
  history: HistoryState;
  cssClass: 'phase-l1' | 'phase-l2' | 'phase-l3';
}


export interface EnergyStatsPopupModel {
  selected: EnergyStatsPeriod;
  loading: boolean;
  rows: PopupRow[];
  onSelect(period: EnergyStatsPeriod): void;
}

export interface PhaseGraphModel {
  enabled: boolean;
  series: PhaseGraphSeries[];
  onToggle(enabled: boolean): void;
}

export interface PriceForecastModel {
  points: PricePoint[];
  now: number;
  currency: string;
  /** Optionele tekst onder de grafiek, bijvoorbeeld het goedkoopste blok. */
  hint?: string;
}

/** Staafgrafiek van de stroomprijs per blok (vandaag en, zodra bekend, morgen). Huidig blok gemarkeerd. */
export function buildPriceGraph(model: PriceForecastModel, language?: string): SVGSVGElement {
  const PH = 96;
  const root = svg('svg', { class: 'graph price-graph', viewBox: `0 0 ${W} ${PH}`, role: 'img', 'aria-label': t('price_forecast', language) });
  const pts = model.points;
  if (pts.length === 0) return root;
  const values = pts.map((p) => p.v);
  const hi = Math.max(0, ...values);
  const lo = Math.min(0, ...values);
  const span = hi - lo || 1;
  const top = 14;
  const bottom = PH - 16;
  const y = (v: number) => top + (1 - (v - lo) / span) * (bottom - top);
  const step = pts.length > 1 ? pts[1]!.t - pts[0]!.t : 3_600_000;
  const start = pts[0]!.t;
  const end = pts[pts.length - 1]!.t + step;
  const x = (ms: number) => PAD.l + ((ms - start) / (end - start)) * (W - PAD.l - PAD.r);
  const barW = Math.max(1, x(start + step) - x(start) - 1);
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  for (const p of pts) {
    const current = model.now >= p.t && model.now < p.t + step;
    const cls = current ? 'bar current' : p.v === minV ? 'bar cheapest' : p.v === maxV ? 'bar priciest' : p.v < 0 ? 'bar negative' : 'bar';
    const y1 = y(Math.max(0, p.v));
    const y2 = y(Math.min(0, p.v));
    root.append(svg('rect', { class: cls, x: x(p.t).toFixed(1), y: y1.toFixed(1), width: barW.toFixed(1), height: Math.max(1, y2 - y1).toFixed(1), rx: 1 }));
  }
  root.append(svg('line', { class: 'zero', x1: PAD.l, x2: W - PAD.r, y1: y(0).toFixed(1), y2: y(0).toFixed(1) }));
  const money = (v: number) => formatCurrency(v, model.currency, language, 2);
  const label = (text: string, xPos: number, yPos: number, anchor: string) => {
    const el = svg('text', { class: 'axis', x: xPos, y: yPos, 'text-anchor': anchor });
    el.textContent = text;
    root.append(el);
  };
  label(`max ${money(maxV)}`, W - PAD.r, 10, 'end');
  label(`min ${money(minV)}`, PAD.l, 10, 'start');
  const dayMs = 86_400_000;
  for (let tick = start; tick <= end; tick += dayMs / 4) {
    const d = new Date(tick);
    label(d.toLocaleTimeString(language || undefined, { hour: '2-digit', minute: '2-digit' }), x(tick), PH - 3, tick === start ? 'start' : tick >= end ? 'end' : 'middle');
  }
  if (end - start > dayMs * 1.2) {
    const midnight = new Date(start);
    midnight.setHours(24, 0, 0, 0);
    root.append(svg('line', { class: 'day-split', x1: x(midnight.getTime()), x2: x(midnight.getTime()), y1: top - 2, y2: bottom }));
  }
  return root;
}

/** Alles wat de detailweergave nodig heeft; wordt door de kaart uit live state samengesteld. */
export interface PopupModel {
  nodeType: string;
  title: string;
  subtitle?: string;
  valueText: string;
  status: EntityStatus;
  rows: PopupRow[];
  history: HistoryState;
  phases?: PhaseGraphModel;
  diagnostics?: DiagnosticPopupModel;
  energyStats?: EnergyStatsPopupModel;
  priceForecast?: PriceForecastModel;
  note?: string;
  powerFormat: PowerFormat;
  language?: string;
}

const W = 320;
const H = 128;
const PAD = { l: 6, r: 6, t: 20, b: 20 };

function signed(watts: number, format: PowerFormat): string {
  return `${watts < 0 ? '−' : ''}${formatPower(watts, format)}`;
}

function clock(ms: number, language?: string): string {
  return new Date(ms).toLocaleTimeString(language || undefined, { hour: '2-digit', minute: '2-digit' });
}

interface InspectorSeries {
  label?: string;
  points: readonly HistoryPoint[];
}

interface InspectorOptions {
  selectedTimestamp?: number;
  selectedLocked?: boolean;
  onSelectedTimestampChange?(timestamp?: number, locked?: boolean): void;
  onInteractionChange?(active: boolean): void;
}

function nearestPoint(points: readonly HistoryPoint[], time: number): HistoryPoint | undefined {
  if (points.length === 0) return undefined;
  let best = points[0]!;
  let distance = Math.abs(best.t - time);
  for (let i = 1; i < points.length; i++) {
    const candidate = points[i]!;
    const next = Math.abs(candidate.t - time);
    if (next < distance) {
      best = candidate;
      distance = next;
    }
  }
  return best;
}

/**
 * Maakt de SVG-grafiek inspecteerbaar. Met de muis volgt de marker de cursor; op touch/click
 * blijft het gekozen tijdstip staan. Zo werkt dezelfde interactie op desktop, tablet en mobiel.
 */
function attachInspector(
  root: SVGSVGElement,
  start: number,
  end: number,
  series: readonly InspectorSeries[],
  format: PowerFormat,
  language?: string,
  options: InspectorOptions = {},
): void {
  if (series.length === 0 || series.every((item) => item.points.length === 0)) return;

  const marker = svg('line', {
    class: 'inspect-marker',
    x1: PAD.l,
    x2: PAD.l,
    y1: PAD.t,
    y2: H - PAD.b,
    visibility: 'hidden',
  });
  const dots = series.map(() => svg('circle', { class: 'inspect-dot', r: 3.2, visibility: 'hidden' }));
  const tooltip = svg('g', { class: 'inspect-tooltip', visibility: 'hidden' });
  const tooltipRect = svg('rect', { rx: 5, ry: 5 });
  const tooltipTexts = Array.from({ length: series.length + 2 }, () => svg('text', { class: 'inspect-text' }));
  tooltip.append(tooltipRect, ...tooltipTexts);
  const hit = svg('rect', {
    class: 'inspect-hit',
    x: PAD.l,
    y: PAD.t,
    width: W - PAD.l - PAD.r,
    height: H - PAD.t - PAD.b,
    fill: 'transparent',
    tabindex: 0,
    role: 'button',
    'aria-label': t('inspect_graph', language),
  });
  root.append(marker, ...dots, tooltip, hit);

  let locked = options.selectedLocked ?? false;
  let draggingPointer: number | undefined;
  let lastX = PAD.l;
  const xFor = (ms: number) => PAD.l + ((ms - start) / Math.max(1, end - start)) * (W - PAD.l - PAD.r);

  const updateAt = (svgX: number, persist = true): void => {
    lastX = Math.max(PAD.l, Math.min(W - PAD.r, svgX));
    const time = start + ((lastX - PAD.l) / (W - PAD.l - PAD.r)) * (end - start);
    const chosen = series.map((item) => nearestPoint(item.points, time));
    const available = chosen.filter((point): point is HistoryPoint => !!point);
    if (available.length === 0) return;
    const anchor = available[0]!;
    const markerX = xFor(anchor.t);
    marker.setAttribute('x1', markerX.toFixed(1));
    marker.setAttribute('x2', markerX.toFixed(1));
    marker.setAttribute('visibility', 'visible');

    const allValues = series.flatMap((item) => item.points.map((p) => p.v));
    const maxV = Math.max(0, ...allValues);
    const minV = Math.min(0, ...allValues);
    const hi = maxV === minV ? minV + 1 : maxV;
    const lo = minV;
    const yFor = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);

    chosen.forEach((point, index) => {
      const dot = dots[index]!;
      if (!point) {
        dot.setAttribute('visibility', 'hidden');
        return;
      }
      dot.setAttribute('cx', xFor(point.t).toFixed(1));
      dot.setAttribute('cy', yFor(point.v).toFixed(1));
      dot.setAttribute('visibility', 'visible');
      if (series.length > 1) dot.setAttribute('class', `inspect-dot phase-${index + 1}`);
    });

    const lines: string[] = [clock(anchor.t, language)];
    if (series.length === 1) {
      lines.push(signed(anchor.v, format));
    } else {
      let total = 0;
      let totalCount = 0;
      chosen.forEach((point, index) => {
        if (!point) return;
        lines.push(`${series[index]?.label ?? `L${index + 1}`}  ${signed(point.v, format)}`);
        total += point.v;
        totalCount++;
      });
      if (totalCount > 0) lines.push(`${t('total_power', language)}  ${signed(total, format)}`);
    }

    const lineHeight = 13;
    const boxW = series.length > 1 ? 118 : 92;
    const boxH = 10 + lines.length * lineHeight;
    const boxX = markerX > W * 0.62 ? markerX - boxW - 7 : markerX + 7;
    const boxY = Math.max(3, PAD.t - 15);
    tooltipRect.setAttribute('x', boxX.toFixed(1));
    tooltipRect.setAttribute('y', boxY.toFixed(1));
    tooltipRect.setAttribute('width', String(boxW));
    tooltipRect.setAttribute('height', String(boxH));
    tooltipTexts.forEach((text, index) => {
      const line = lines[index];
      if (line === undefined) {
        text.setAttribute('visibility', 'hidden');
        return;
      }
      text.textContent = line;
      text.setAttribute('x', (boxX + 7).toFixed(1));
      text.setAttribute('y', (boxY + 13 + index * lineHeight).toFixed(1));
      text.setAttribute('visibility', 'visible');
      text.setAttribute('class', index === 0 ? 'inspect-text inspect-time' : 'inspect-text');
    });
    tooltip.setAttribute('visibility', 'visible');
    hit.setAttribute('aria-label', `${clock(anchor.t, language)}: ${lines.slice(1).join(', ')}`);
    if (persist) options.onSelectedTimestampChange?.(anchor.t, locked);
  };

  const svgXFromPointer = (ev: PointerEvent): number => {
    const rect = root.getBoundingClientRect();
    return ((ev.clientX - rect.left) / Math.max(1, rect.width)) * W;
  };
  const hide = (): void => {
    marker.setAttribute('visibility', 'hidden');
    dots.forEach((dot) => dot.setAttribute('visibility', 'hidden'));
    tooltip.setAttribute('visibility', 'hidden');
  };

  if (options.selectedTimestamp !== undefined && Number.isFinite(options.selectedTimestamp)) {
    const restored = Math.max(start, Math.min(end, options.selectedTimestamp));
    updateAt(xFor(restored), false);
  }

  hit.addEventListener('pointermove', (ev) => {
    if (ev.pointerType !== 'mouse') {
      if (draggingPointer !== ev.pointerId) return;
      ev.preventDefault();
    }
    updateAt(svgXFromPointer(ev));
  });
  hit.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    locked = true;
    draggingPointer = ev.pointerId;
    options.onInteractionChange?.(true);
    try { hit.setPointerCapture(ev.pointerId); } catch { /* older webviews */ }
    updateAt(svgXFromPointer(ev));
  });
  const finishPointer = (ev: PointerEvent): void => {
    if (draggingPointer !== ev.pointerId) return;
    try { if (hit.hasPointerCapture(ev.pointerId)) hit.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
    draggingPointer = undefined;
    options.onInteractionChange?.(false);
  };
  hit.addEventListener('pointerup', finishPointer);
  hit.addEventListener('pointercancel', finishPointer);
  hit.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType !== 'mouse' || locked) return;
    options.onSelectedTimestampChange?.(undefined, false);
    hide();
  });
  hit.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      locked = false;
      options.onSelectedTimestampChange?.(undefined, false);
      hide();
      return;
    }
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    ev.preventDefault();
    locked = true;
    updateAt(lastX + (ev.key === 'ArrowRight' ? 8 : -8));
  });
}

/** Tekent de 24-uursgrafiek als kale SVG: geen externe grafiekbibliotheek nodig. */
export function buildGraph(
  points: readonly HistoryPoint[],
  start: number,
  end: number,
  format: PowerFormat,
  language?: string,
  inspector: InspectorOptions = {},
): SVGSVGElement {
  const root = svg('svg', { class: 'graph interactive-graph', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': t('last_24h', language) });

  const values = points.map((p) => p.v);
  const maxV = Math.max(0, ...values);
  const minV = Math.min(0, ...values);
  const hi = maxV === minV ? minV + 1 : maxV;
  const lo = minV;

  const x = (ms: number) => PAD.l + ((ms - start) / (end - start)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const y0 = y(0);

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const area = `${line} L${x(last.t).toFixed(1)} ${y0.toFixed(1)} L${x(first.t).toFixed(1)} ${y0.toFixed(1)} Z`;

  root.append(
    svg('line', { class: 'zero', x1: PAD.l, x2: W - PAD.r, y1: y0.toFixed(1), y2: y0.toFixed(1) }),
    svg('path', { class: 'area', d: area }),
    svg('path', { class: 'trace', d: line, fill: 'none' }),
    svg('text', { class: 'axis', x: PAD.l, y: 12 }, `${t('maximum', language)} ${signed(maxV, format)}`),
    svg('text', { class: 'axis', x: PAD.l, y: H - 5 }, clock(start, language)),
    svg('text', { class: 'axis', x: W - PAD.r, y: H - 5, 'text-anchor': 'end' }, clock(end, language)),
  );
  if (minV < 0) {
    root.append(svg('text', { class: 'axis', x: W - PAD.r, y: 12, 'text-anchor': 'end' }, `${t('minimum', language)} ${signed(minV, format)}`));
  }
  attachInspector(root, start, end, [{ points }], format, language, inspector);
  return root;
}

/** Driefaseweergave: dezelfde tijdas en schaal voor L1/L2/L3, zodat de lijnen direct vergelijkbaar zijn. */
export function buildPhaseGraph(
  series: readonly PhaseGraphSeries[],
  format: PowerFormat,
  language?: string,
  inspector: InspectorOptions = {},
): HTMLElement {
  const ready = series.filter((s): s is PhaseGraphSeries & { history: Extract<HistoryState, { kind: 'ready' }> } => s.history.kind === 'ready');
  if (ready.length === 0) {
    const loading = series.some((s) => s.history.kind === 'loading');
    return html('div', { class: 'popup-empty' }, t(loading ? 'loading' : 'no_history', language));
  }

  const start = Math.min(...ready.map((s) => s.history.start));
  const end = Math.max(...ready.map((s) => s.history.end));
  const values = ready.flatMap((s) => s.history.points.map((p) => p.v));
  const maxV = Math.max(0, ...values);
  const minV = Math.min(0, ...values);
  const hi = maxV === minV ? minV + 1 : maxV;
  const lo = minV;
  const x = (ms: number) => PAD.l + ((ms - start) / (end - start)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const y0 = y(0);
  const root = svg('svg', { class: 'graph phase-graph interactive-graph', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${t('last_24h', language)} L1 L2 L3` });
  root.append(
    svg('line', { class: 'zero', x1: PAD.l, x2: W - PAD.r, y1: y0.toFixed(1), y2: y0.toFixed(1) }),
    svg('text', { class: 'axis', x: PAD.l, y: 12 }, `${t('maximum', language)} ${signed(maxV, format)}`),
    svg('text', { class: 'axis', x: PAD.l, y: H - 5 }, clock(start, language)),
    svg('text', { class: 'axis', x: W - PAD.r, y: H - 5, 'text-anchor': 'end' }, clock(end, language)),
  );
  if (minV < 0) root.append(svg('text', { class: 'axis', x: W - PAD.r, y: 12, 'text-anchor': 'end' }, `${t('minimum', language)} ${signed(minV, format)}`));

  for (const item of ready) {
    const line = item.history.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(' ');
    root.append(svg('path', { class: `phase-trace ${item.cssClass}`, d: line, fill: 'none' }));
  }
  attachInspector(root, start, end, ready.map((item) => ({ label: item.label, points: item.history.points })), format, language, inspector);

  const legend = html('div', { class: 'phase-legend' });
  for (const item of series) {
    legend.append(html('span', { class: `phase-key ${item.cssClass}` }, html('i', {}), item.label));
  }
  return html('div', { class: 'phase-graph-wrap' }, root, legend);
}

export class Popup {
  readonly el: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly body: HTMLElement;
  private readonly closeButton: HTMLButtonElement;
  private opener: { focus(): void } | null = null;
  private signature = '';
  private selectedGraphTimestamp?: number;
  private selectedGraphLocked = false;
  private graphInteracting = false;
  private pointerDown = false;
  private clicking = false;
  private pendingModel?: PopupModel;

  constructor(private readonly onClose: () => void) {
    this.heading = html('h2', { class: 'popup-title' });
    this.closeButton = html('button', { class: 'popup-close', type: 'button' }, '×');
    this.body = html('div', { class: 'popup-body' });
    const head = html('div', { class: 'popup-head' }, this.heading, this.closeButton);
    this.panel = html('div', { class: 'popup-panel', role: 'dialog', 'aria-modal': 'true' }, head, this.body);
    this.el = html('div', { class: 'popup', hidden: '' }, this.panel);

    this.closeButton.addEventListener('click', () => this.onClose());
    this.panel.addEventListener('click', () => { this.clicking = true; }, true);
    this.panel.addEventListener('click', () => { this.clicking = false; });
    // Live values arrive every few seconds. Rebuilding while a button is pressed would remove it before the
    // click happens, so updates wait until the pointer is released.
    this.panel.addEventListener('pointerdown', () => {
      this.pointerDown = true;
      const release = () => {
        window.removeEventListener('pointerup', release, true);
        window.removeEventListener('pointercancel', release, true);
        // After the click event, which follows pointerup.
        setTimeout(() => {
          this.pointerDown = false;
          this.flushPending();
        }, 0);
      };
      window.addEventListener('pointerup', release, true);
      window.addEventListener('pointercancel', release, true);
    });
    this.el.addEventListener('click', (ev) => {
      if (ev.target === this.el) this.onClose();
    });
    this.el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        this.onClose();
      }
    });
  }

  get isOpen(): boolean {
    return !this.el.hasAttribute('hidden');
  }

  open(model: PopupModel, opener?: { focus(): void } | null): void {
    this.opener = opener ?? null;
    this.signature = '';
    this.selectedGraphTimestamp = undefined;
    this.selectedGraphLocked = false;
    this.graphInteracting = false;
    this.pointerDown = false;
    this.pendingModel = undefined;
    this.el.removeAttribute('hidden');
    this.update(model);
    this.closeButton.focus();
  }

  close(): void {
    this.el.setAttribute('hidden', '');
    this.selectedGraphTimestamp = undefined;
    this.selectedGraphLocked = false;
    this.graphInteracting = false;
    this.pendingModel = undefined;
    this.opener?.focus();
    this.opener = null;
  }

  private flushPending(): void {
    if (this.graphInteracting || this.pointerDown || !this.pendingModel || !this.isOpen) return;
    const pending = this.pendingModel;
    this.pendingModel = undefined;
    this.update(pending);
  }

  update(model: PopupModel): void {
    // Do not replace the SVG while a pointer is actively dragging across it.
    // Replacing the captured element would end the gesture on mobile/tablet and mouse drag.
    // Keep only the newest live model and render it immediately after pointerup/cancel.
    // A click handler asking for a redraw runs while pointerDown is still set; it must not wait.
    if (this.graphInteracting || (this.pointerDown && !this.clicking)) {
      this.pendingModel = model;
      return;
    }
    this.pendingModel = undefined;

    const phaseSig = model.phases ? {
      enabled: model.phases.enabled,
      series: model.phases.series.map((s) => [s.label, s.history.kind === 'ready' ? [s.history.points.length, s.history.end] : s.history.kind]),
    } : undefined;
    const sig = JSON.stringify({ ...model, phases: phaseSig, history: model.history.kind === 'ready' ? [model.history.points.length, model.history.end] : model.history.kind });
    if (sig === this.signature) return;
    this.signature = sig;

    const { language } = model;
    this.panel.className = `popup-panel type-${model.nodeType}`;
    this.panel.setAttribute('data-status', model.status);
    this.panel.setAttribute('aria-label', model.title);
    this.heading.textContent = model.title;
    this.closeButton.setAttribute('aria-label', t('close', language));

    const big = html(
      'div',
      { class: 'popup-big' },
      html('span', { class: 'popup-value' }, model.valueText),
      html('span', { class: 'popup-label' }, model.subtitle ?? t('current_power', language)),
    );

    const inspector: InspectorOptions = {
      selectedTimestamp: this.selectedGraphTimestamp,
      selectedLocked: this.selectedGraphLocked,
      onSelectedTimestampChange: (timestamp, locked = false) => {
        this.selectedGraphTimestamp = timestamp;
        this.selectedGraphLocked = timestamp !== undefined && locked;
      },
      onInteractionChange: (active) => {
        this.graphInteracting = active;
        if (!active) this.flushPending();
      },
    };

    let graph: Node;
    if (model.phases?.enabled) {
      graph = buildPhaseGraph(model.phases.series, model.powerFormat, language, inspector);
    } else {
      switch (model.history.kind) {
        case 'ready':
          graph = buildGraph(model.history.points, model.history.start, model.history.end, model.powerFormat, language, inspector);
          break;
        case 'loading':
          graph = html('div', { class: 'popup-empty' }, t('loading', language));
          break;
        default:
          graph = html('div', { class: 'popup-empty' }, t('no_history', language));
      }
    }
    const graphBox = html('section', { class: 'popup-section' }, html('h3', {}, t('last_24h', language)), graph);
    if (model.phases) {
      const checkbox = html('input', { type: 'checkbox' });
      checkbox.checked = model.phases.enabled;
      checkbox.addEventListener('change', () => model.phases?.onToggle(checkbox.checked));
      graphBox.append(html('label', { class: 'phase-toggle' }, checkbox, html('span', {}, t('show_phases', language)), html('small', {}, t('phase_graph_hint', language))));
    }

    const rows = html('dl', { class: 'popup-rows' });
    for (const row of model.rows) rows.append(html('dt', {}, row.label), html('dd', {}, row.value));

    this.body.replaceChildren(big, graphBox);
    if (model.rows.length > 0) this.body.append(rows);
    if (model.priceForecast && model.priceForecast.points.length > 0) {
      const box = html('section', { class: 'popup-section price-forecast' }, html('h3', {}, t('price_forecast', language)), buildPriceGraph(model.priceForecast, language));
      if (model.priceForecast.hint) box.append(html('p', { class: 'price-hint' }, model.priceForecast.hint));
      this.body.append(box);
    }
    if (model.energyStats) {
      const stats = html('section', { class: 'energy-stats' }, html('h3', {}, t('energy_costs', language)));
      const tabs = html('div', { class: 'energy-stats-tabs', role: 'tablist' });
      const periods: Array<[EnergyStatsPeriod, string]> = [
        ['today', t('period_today', language)],
        ['week', t('period_week', language)],
        ['month', t('period_month', language)],
      ];
      for (const [period, label] of periods) {
        const button = html('button', { type: 'button', class: `energy-stats-tab${model.energyStats.selected === period ? ' active' : ''}` }, label);
        button.addEventListener('click', () => model.energyStats?.onSelect(period));
        tabs.append(button);
      }
      stats.append(tabs);
      if (model.energyStats.rows.length === 0) {
        stats.append(html('div', { class: 'energy-stats-loading' }, t(model.energyStats.loading ? 'loading' : 'energy_stats_unavailable', language)));
      } else {
        // While loading, placeholder rows keep the popup at the same height.
        const statRows = html('dl', { class: 'energy-stats-rows', 'aria-busy': String(model.energyStats.loading) });
        for (const row of model.energyStats.rows) statRows.append(html('dt', {}, row.label), html('dd', {}, row.value));
        stats.append(statRows);
      }
      this.body.append(stats);
    }
    if (model.diagnostics) {
      const box = html('section', { class: `diagnostics diagnostics-${model.diagnostics.severity}` },
        html('div', { class: 'diagnostics-head' },
          html('span', { class: 'diagnostics-dot', 'aria-hidden': 'true' }),
          html('h3', {}, t('diagnostics', language)),
        ),
      );
      if (model.diagnostics.message) box.append(html('p', { class: 'diagnostics-message' }, model.diagnostics.message));
      if (model.diagnostics.rows.length > 0) {
        const diagnosticRows = html('dl', { class: 'diagnostics-rows' });
        for (const row of model.diagnostics.rows) diagnosticRows.append(html('dt', {}, row.label), html('dd', {}, row.value));
        box.append(diagnosticRows);
      }
      this.body.append(box);
    }
    if (model.note) this.body.append(html('p', { class: 'popup-note' }, model.note));
  }
}
