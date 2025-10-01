"use client";

import React, { useEffect, useMemo, useState } from "react";

const COMPASS_NORTH_OFFSET_DEGREES = 0; // Rotate clockwise to align the compass

// Lightweight inline charts (SVG)
type SparklineProps = {
  data: number[];
  width?: number; // base logical width used for viewBox; SVG scales to 100%
  height?: number;
  color?: string;
  strokeWidth?: number;
  yMin?: number;
  yMax?: number;
  bands?: Array<{ from: number; to: number; color: string; opacity?: number }>;
  xBands?: Array<{ fromX: number; toX: number; color: string; opacity?: number }>; // in data index space (0..n-1) or as fractions if 0..1
  refLines?: Array<{ y: number; color?: string; dash?: string; label?: string }>; // y in data units
  showXTicks?: boolean;
  xTickStep?: number;
  xTickLabel?: (i: number) => string;
  highlightMax?: boolean;
  spikeAtIdx?: number;
  spikeIndices?: number[];
  spikeColor?: string;
  spikeWidthPx?: number;
  bottomLabelSpace?: number; // extra px reserved at bottom for tick labels
};

function Sparkline({
  data,
  width = 220,
  height = 64,
  color = "#60a5fa",
  strokeWidth = 2,
  yMin,
  yMax,
  bands,
  xBands,
  refLines,
  showXTicks,
  xTickStep = 6,
  xTickLabel,
  highlightMax = false,
  spikeAtIdx,
  spikeIndices,
  spikeColor = '#ef4444',
  spikeWidthPx = 28,
  bottomLabelSpace = 22,
}: SparklineProps) {
  const pad = 6;
  const bw = width; // base logical width for viewBox math
  const n = data.length;
  const min = yMin ?? Math.min(...data);
  const max = yMax ?? Math.max(...data);
  const range = max - min || 1;
  const sx = (i: number) => pad + (i * (bw - 2 * pad)) / Math.max(1, n - 1);
  // Constrain plot area to leave room for tick labels at the bottom
  const plotH = Math.max(1, height - bottomLabelSpace - 2 * pad);
  const sy = (v: number) => pad + plotH * (1 - (v - min) / range);

  // Points for curve
  const pts = data.map((v, i) => ({ x: sx(i), y: sy(v) }));
  // Catmull–Rom to cubic Bezier path
  function strokePath(points: { x: number; y: number }[]) {
    if (points.length === 0) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    const alpha = 0.5;
    const segs: string[] = [];
    segs.push(`M ${points[0].x} ${points[0].y}`);
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const d1 = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
      const d2 = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      const d3 = Math.hypot(p3.x - p2.x, p3.y - p2.y) || 1;
      const A = (2 * Math.pow(d1, 2 * alpha) + 3 * Math.pow(d1, alpha) * Math.pow(d2, alpha) + Math.pow(d2, 2 * alpha));
      const B = (2 * Math.pow(d3, 2 * alpha) + 3 * Math.pow(d3, alpha) * Math.pow(d2, alpha) + Math.pow(d2, 2 * alpha));
      const c1x = p1.x + (Math.pow(d1, 2 * alpha) * (p2.x - p0.x)) / (3 * A);
      const c1y = p1.y + (Math.pow(d1, 2 * alpha) * (p2.y - p0.y)) / (3 * A);
      const c2x = p2.x - (Math.pow(d3, 2 * alpha) * (p3.x - p1.x)) / (3 * B);
      const c2y = p2.y - (Math.pow(d3, 2 * alpha) * (p3.y - p1.y)) / (3 * B);
      segs.push(`C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`);
    }
    return segs.join(" ");
  }

  const d = strokePath(pts);

  // Gradient fill under the curve for readability
  function hexToRgba(hex: string, a: number) {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
    if (!m) return `rgba(96,165,250,${a})`;
    const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const uid = React.useId().replace(/:/g, "");
  const gid = `spark-grad-${uid}`;
  const gidSpike = `spark-spike-${uid}`;
  const clipId = `spark-clip-${uid}`;
  const yBottom = height - pad - Math.max(0, bottomLabelSpace);
  const dFill = d ? `${d} L ${pts[pts.length - 1]?.x ?? pad} ${yBottom} L ${pts[0]?.x ?? pad} ${yBottom} Z` : "";
  const maxIdx = data.length ? data.indexOf(Math.max(...data)) : -1;

  return (
    <svg width="100%" height={height} viewBox={`0 0 ${bw} ${height}`}
      style={{ display: 'block' }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={hexToRgba(color, 0.28)} />
          <stop offset="100%" stopColor={hexToRgba(color, 0)} />
        </linearGradient>
        {typeof spikeAtIdx === 'number' ? (
          <linearGradient id={gidSpike} gradientUnits="userSpaceOnUse" x1={sx(spikeAtIdx) - spikeWidthPx / 2} y1={0} x2={sx(spikeAtIdx) + spikeWidthPx / 2} y2={0}>
            <stop offset="0%" stopColor={hexToRgba(spikeColor, 0)} />
            <stop offset="50%" stopColor={hexToRgba(spikeColor, 0.32)} />
            <stop offset="100%" stopColor={hexToRgba(spikeColor, 0)} />
          </linearGradient>
        ) : null}
        <clipPath id={clipId}>
          {dFill ? <path d={dFill} /> : <rect x={0} y={0} width={bw} height={height} />}
        </clipPath>
      </defs>
      {/* time bands (x) */}
      {xBands?.map((b, i) => {
        const fx = (x: number) => (x <= 1 ? x * (n - 1) : x);
        const x1 = sx(fx(b.fromX));
        const x2 = sx(fx(b.toX));
        const w = Math.max(0, x2 - x1);
        return (
          <rect key={`xb-${i}`} x={x1} y={pad} width={w} height={plotH}
            fill={b.color} opacity={b.opacity ?? 0.08} />
        );
      })}
      {/* bands in data units (y from bottom) */}
       {bands?.map((b, i) => {
        const y1 = sy(b.to);
        const y2 = sy(b.from);
        const h = Math.max(0, y2 - y1);
        return (
          <rect key={`yb-${i}`} x={0} y={y1} width={bw} height={h}
            fill={b.color} opacity={b.opacity ?? 0.12} />
        );
      })}
      {/* filled area under curve */}
      {dFill ? <path d={dFill} fill={`url(#${gid})`} stroke="none" /> : null}
      {/* spike highlight band(s) clipped under curve */}
      {typeof spikeAtIdx === 'number' ? (
        <rect clipPath={`url(#${clipId})`} x={sx(spikeAtIdx) - spikeWidthPx / 2} y={pad} width={spikeWidthPx} height={yBottom - pad} fill={`url(#${gidSpike})`} />
      ) : null}
      {Array.isArray(spikeIndices) ? spikeIndices.map((idx, i) => (
        <rect key={`spk-${i}`} clipPath={`url(#${clipId})`} x={sx(idx) - spikeWidthPx / 2} y={pad} width={spikeWidthPx} height={yBottom - pad} fill={`url(#${gidSpike})`} />
      )) : null}
      {/* reference lines */}
      {refLines?.map((r, i) => (
        <g key={i}>
          <line x1={0} x2={bw} y1={sy(r.y)} y2={sy(r.y)}
            stroke={r.color || '#94a3b8'} strokeDasharray={r.dash || '4 3'} strokeWidth={1} />
          {r.label ? (
            <text x={bw - 4} y={sy(r.y) - 2} textAnchor="end" fontSize={10} fill={r.color || '#cbd5e1'}>
              {r.label}
            </text>
          ) : null}
        </g>
      ))}
      {/* highlight max spike */}
      {highlightMax && maxIdx >= 0 ? (
        <line x1={sx(maxIdx)} x2={sx(maxIdx)} y1={pad} y2={yBottom}
          stroke={hexToRgba(color, 0.35)} strokeWidth={1} />
      ) : null}
      {/* x-axis ticks */}
      {showXTicks ? (
        <g>
          {(() => {
            const ticks: number[] = [];
            const step = Math.max(1, xTickStep);
            for (let i = 0; i < n; i += step) ticks.push(i);
            if (ticks.length === 0 || ticks[ticks.length - 1] !== n - 1) ticks.push(n - 1);
            return ticks.map((i, idx) => (
              <g key={`t${idx}`}>
                <line x1={sx(i)} x2={sx(i)} y1={yBottom + 2} y2={yBottom + 10}
                  stroke="#94a3b8" strokeWidth={1} />
                <text x={sx(i)} y={yBottom + 26} fontSize={9} textAnchor="middle" fill="#94a3b8">
                  {xTickLabel ? xTickLabel(i) : `${String(i).padStart(2, '0')}:00`}
                </text>
              </g>
            ));
          })()}
        </g>
      ) : null}
      {/* curve */}
      <path d={d} fill="none" stroke={color} strokeWidth={strokeWidth} />
    </svg>
  );
}

// Small UI atoms for a cleaner look
function Dot({ color = '#10b981', size = 8 }: { color?: string; size?: number }) {
  return (
    <span
      style={{
        display: 'inline-block',
        width: size,
        height: size,
        borderRadius: size,
        background: color,
      }}
    />
  );
}

function Pill({
  children,
  color = 'rgba(255,255,255,0.06)',
  text = '#e5e7eb',
}: {
  children: React.ReactNode;
  color?: string;
  text?: string;
}) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 10px',
        borderRadius: 999,
        background: color,
        color: text,
        fontSize: 12,
      }}
    >
      {children}
    </span>
  );
}

type SystemState = {
  id: string;
  label: string;
  enabled: boolean;
  value: number; // current kW
};

function clamp(v: number, a = 0, b = 999) {
  return Math.max(a, Math.min(b, v));
}

export default function OverlayPanel(): React.ReactElement {
  // mock systems
  const initial = useMemo<SystemState[]>(
    () => [
      { id: "hvac-1", label: "HVAC 1", enabled: true, value: 4.2 },
      { id: "hvac-2", label: "HVAC 2", enabled: true, value: 3.6 },
      { id: "pumps", label: "Primary Pumps", enabled: true, value: 1.1 },
      { id: "lights", label: "Lighting", enabled: true, value: 0.8 },
    ],
    []
  );

  const [systems, setSystems] = useState<SystemState[]>(initial);
  const [powerScale, setPowerScale] = useState(1);
  const [running, setRunning] = useState(true);
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [activeAlerts, setActiveAlerts] = useState<Record<string, string>>({});
  const [simulateIssue, setSimulateIssue] = useState(false);
  // Track active DigitalPowerMeter highlights (optional; can be empty if using id-based fallback)
  const [activeDpms, setActiveDpms] = useState<Array<{ floor: number; meter: 'A' | 'B'; zone: string }>>([]);
  // Per-zone overrides (simulate events)
  const [zoneOverrides, setZoneOverrides] = useState<Record<string, Partial<{ co2: number; pm25: number; kw: number }>>>({});
  const [uiAlerts, setUiAlerts] = useState<string[]>([
    '10:12 Voltage imbalance ≥2% on L3 (MTR_LV1)',
    '09:55 CO₂ ≥1000 ppm in OpenOffice (15 min)'
  ]);
  const [cityOpacity, setCityOpacity] = useState(1);
  const [cityGrey, setCityGrey] = useState(false);
  const [cityWhite, setCityWhite] = useState(true); // default to white style per request

  // Mobile drawers state
  const [isMobile, setIsMobile] = useState(false);
  const [leftOpen, setLeftOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const hasAlerts = uiAlerts.length > 0;
  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth <= 768);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  // When revealing the Overview (left drawer) on mobile, close other drawers
  useEffect(() => {
    if (isMobile && leftOpen) {
      if (alertsOpen) setAlertsOpen(false);
      if (quickOpen) setQuickOpen(false);
    }
  }, [isMobile, leftOpen]);
  const [cutRadius, setCutRadius] = useState(480); // default reveal cutout radius to 480px
  const [panLocked, setPanLocked] = useState(true);
  const [selectedFloor, setSelectedFloor] = useState<number | 'all'>('all');

  // Mock series data (24h @ 1h) with live fluctuation
  function initPowerSeries() {
    const out: number[] = [];
    for (let h = 0; h < 24; h++) {
      const dayPhase = Math.sin(((h - 6) / 24) * Math.PI * 2); // peak midday
      const base = 160 + 80 * Math.max(0, dayPhase); // 160..240 base
      const peakBoost = h >= 11 && h <= 16 ? 60 : 0; // lunch/early afternoon bump
      const noise = (Math.sin(h * 1.7) + Math.cos(h * 0.8)) * 6;
      out.push(Math.max(60, Math.min(380, base + peakBoost + noise)));
    }
    return out;
  }
  const [powerSeries, setPowerSeries] = useState<number[]>(() => initPowerSeries());

  // Simple smoothing/lifting helpers to keep series readable and above low baselines
  function smoothAndLift(
    arr: number[],
    window = 3,
    lift = 0,
    clampMin?: number,
    clampMax?: number
  ) {
    const half = Math.floor(window / 2);
    const sm: number[] = arr.map((_, i) => {
      let s = 0,
        c = 0;
      for (let k = -half; k <= half; k++) {
        const j = i + k;
        if (j >= 0 && j < arr.length) {
          s += arr[j];
          c++;
        }
      }
      let v = s / Math.max(1, c) + lift;
      if (clampMin !== undefined) v = Math.max(clampMin, v);
      if (clampMax !== undefined) v = Math.min(clampMax, v);
      return v;
    });
    return sm;
  }

  function initCo2Series() {
    const raw: number[] = [];
    for (let h = 0; h < 24; h++) {
      const occ = h >= 8 && h <= 19 ? 1 : 0.45; // slightly higher off-hours baseline
      const wave = 520 + 520 * Math.max(0, Math.sin(((h - 9) / 24) * Math.PI * 2));
      const noise = (Math.sin(h * 2.1) - Math.cos(h * 1.3)) * 18;
      raw.push(wave * occ + noise);
    }
    return smoothAndLift(raw, 3, 120, 500, 1500);
  }
  const [co2Series, setCo2Series] = useState<number[]>(() => initCo2Series());

  function initPm25Series() {
    const raw: number[] = [];
    for (let h = 0; h < 24; h++) {
      const bg = 12 + 10 * Math.max(0, Math.sin(((h - 7) / 24) * Math.PI * 2));
      const spike = (h === 7 || h === 18) ? 12 : 0;
      const noise = (Math.sin(h * 0.9) + Math.cos(h * 1.4)) * 2;
      raw.push(bg + spike + noise);
    }
    return smoothAndLift(raw, 3, 3, 6, 60);
  }
  const [pm25Series, setPm25Series] = useState<number[]>(() => initPm25Series());

  // Live fluctuation: drift towards baseline + jitter, shifting window every few seconds
  const powerTickRef = React.useRef(24);
  const co2TickRef = React.useRef(24);
  const pmTickRef = React.useRef(24);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setPowerSeries((prev) => {
        const h = powerTickRef.current % 24;
        const dayPhase = Math.sin(((h - 6) / 24) * Math.PI * 2);
        const base = 160 + 80 * Math.max(0, dayPhase);
        const peakBoost = h >= 11 && h <= 16 ? 60 : 0;
        const baseline = Math.max(60, Math.min(380, base + peakBoost));
        const last = prev[prev.length - 1] ?? baseline;
        const drift = (baseline - last) * 0.25 + (Math.random() - 0.5) * 3.5;
        const next = Math.max(60, Math.min(380, last + drift));
        powerTickRef.current++;
        return prev.length ? [...prev.slice(1), next] : [next];
      });
      setCo2Series((prev) => {
        const h = co2TickRef.current % 24;
        const occ = h >= 8 && h <= 19 ? 1 : 0.5;
        const wave = 520 + 520 * Math.max(0, Math.sin(((h - 9) / 24) * Math.PI * 2));
        const baseline = wave * occ + 120;
        const last = prev[prev.length - 1] ?? baseline;
        const drift = (baseline - last) * 0.18 + (Math.random() - 0.5) * 10;
        const next = Math.max(500, Math.min(1500, last + drift));
        co2TickRef.current++;
        return prev.length ? [...prev.slice(1), next] : [next];
      });
      setPm25Series((prev) => {
        const h = pmTickRef.current % 24;
        const bg = 12 + 10 * Math.max(0, Math.sin(((h - 7) / 24) * Math.PI * 2));
        const baseline = bg + (h === 7 || h === 18 ? 12 : 0) + 3;
        const last = prev[prev.length - 1] ?? baseline;
        const drift = (baseline - last) * 0.2 + (Math.random() - 0.5) * 1.2;
        const next = Math.max(6, Math.min(60, last + drift));
        pmTickRef.current++;
        return prev.length ? [...prev.slice(1), next] : [next];
      });
    }, 2500);
    return () => clearInterval(id);
  }, [running]);

  const pNow = powerSeries[powerSeries.length - 1] ?? 0; // legacy global series
  const pPeak = Math.max(...powerSeries);
  const p95 = useMemo(() => {
    const sorted = [...powerSeries].sort((a, b) => a - b);
    const idx = Math.floor(0.95 * (sorted.length - 1));
    return sorted[idx] ?? pPeak;
  }, [powerSeries]);
  const todayKWh = useMemo(() => powerSeries.reduce((a, b) => a + b, 0), [powerSeries]);

  // Zones and helpers declared before any memo that uses them
  type Zone = { name: string; floor: number };
  // Default to a model-aligned set; will be replaced if 3D scene publishes zones
  const [zones, setZones] = useState<Zone[]>([
    { name: 'Lobby', floor: 1 },
    { name: 'Lab', floor: 2 },
    { name: 'Meeting A', floor: 3 },
    { name: 'OpenOffice', floor: 4 },
    { name: 'Executive Office', floor: 5 },
  ]);
  useEffect(() => {
    function onZones(e: Event) {
      const detail = (e as CustomEvent).detail as { zones?: Zone[] } | undefined;
      if (!detail?.zones) return;
      // Deduplicate by name; keep order from model
      const seen = new Set<string>();
      const clean = detail.zones.filter(z => {
        const k = `${z.name}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      if (clean.length) setZones(clean);
    }
    window.addEventListener('ems-zones-model', onZones as EventListener);
    return () => window.removeEventListener('ems-zones-model', onZones as EventListener);
  }, []);

  function seeded(name: string) {
    // simple deterministic pseudo-random from string
    let h = 2166136261 >>> 0;
    for (let i = 0; i < name.length; i++) {
      h ^= name.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (min: number = 0, max: number = 1): number => {
      h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
      const u = (h >>> 0) / 0xffffffff;
      return min + u * (max - min);
    };
  }

  type ZoneSnapshot = {
    name: string;
    floor: number;
    co2: number;
    pm25: number;
    temp: number;
    rh: number;
    iaq: 'ok' | 'warn' | 'crit';
    kw: number;
    trend: 'up' | 'flat' | 'down';
  };

  // Derive per-zone current snapshots for all zones (not just worst 5)
  const zonesAll = useMemo<ZoneSnapshot[]>(() => {
    const lastIdx = co2Series.length - 1;
    const prevIdx = Math.max(0, lastIdx - 1);
    return zones.map((z) => {
      const rand = seeded(z.name);
      const baseC = co2Series[lastIdx] ?? 600;
      const w = rand(0, 1);
      let c = baseC * (0.95 + 0.6 * w) + rand(-40, 200 * (0.5 + w));
      c = Math.max(500, Math.min(1500, c));
      let p = (pm25Series[lastIdx] ?? 12) + rand(-4, 6);
      const t = 23.5 + rand(-0.8, 1.6);
      const h = 48 + rand(-6, 10);
      let kw = 0.8 + rand(0, 1.0);
      const ov = zoneOverrides[z.name];
      if (ov?.co2 !== undefined) c = ov.co2;
      if (ov?.pm25 !== undefined) p = ov.pm25;
      if (ov?.kw !== undefined) kw = ov.kw;
      const dc = (co2Series[lastIdx] ?? 0) - (co2Series[prevIdx] ?? 0) + rand(-20, 20);
      const trend: ZoneSnapshot['trend'] = dc > 15 ? 'up' : dc < -15 ? 'down' : 'flat';
      let iaq: ZoneSnapshot['iaq'] = c > 1200 || p > 35 ? 'crit' : c > 1000 || p > 25 ? 'warn' : 'ok';
      // Escalate severity based on power overload thresholds to bubble up in worst zones
      if (kw >= 3.0) iaq = 'crit';
      else if (kw >= 2.4 && iaq === 'ok') iaq = 'warn';
      return { name: z.name, floor: z.floor, co2: Math.round(c), pm25: Math.round(p), temp: Math.round(t * 10) / 10, rh: Math.round(h), iaq, kw: Math.max(0, Math.round(kw)), trend };
    });
  }, [zones, co2Series, pm25Series, zoneOverrides]);

  // Sum of all rooms' current power as kW Now
  const kwNow = useMemo(() => zonesAll.reduce((s, z) => s + (z.kw || 0), 0), [zonesAll]);

  // Define a dynamic "contract" as 2 kW per room for sensitivity
  const contractKW = Math.max(4, zones.length * 2);

  // Build synthetic per-room hourly series and sum across rooms for "rooms Today kWh" and peak
  const roomsPowerSeries = useMemo<number[]>(() => {
    const hours = 24;
    const sum: number[] = Array.from({ length: hours }, () => 0);
    zones.forEach((z) => {
      const rand = seeded(z.name);
      for (let h = 0; h < hours; h++) {
        // Scale global profile to per-room low-usage envelope
        const base = (powerSeries[h] ?? 0) / 60; // scale down
        const factor = 0.9 + rand(0, 0.25);
        const val = Math.max(0.4, Math.min(1.8, base * factor));
        sum[h] += val;
      }
      // Apply current override to the most recent hour
      const ov = zoneOverrides[z.name];
      if (ov?.kw !== undefined) {
        const h = hours - 1;
        const baseline = Math.max(0.4, Math.min(1.8, (powerSeries[h] ?? 0) / 60 * (0.9 + rand(0, 0.25)) ));
        sum[h] += Math.max(0, ov.kw - baseline);
      }
    });
    return sum;
  }, [zones, powerSeries, zoneOverrides]);

  const roomsTodayKWh = useMemo(() => roomsPowerSeries.reduce((a, b) => a + b, 0), [roomsPowerSeries]);
  // Cumulative energy over the day (kWh-ish from hourly bins)
  const totalEnergySeries = useMemo<number[]>(() => {
    let acc = 0;
    return roomsPowerSeries.map((v) => (acc += v));
  }, [roomsPowerSeries]);
  const roomsPeakKW = useMemo(() => Math.max(...roomsPowerSeries), [roomsPowerSeries]);

  // Average per-hour CO2 and PM2.5 across rooms (24h series)
  const avgCo2Series = useMemo<number[]>(() => {
    const hours = 24;
    const out: number[] = [];
    for (let h = 0; h < hours; h++) {
      let sum = 0;
      zones.forEach((z) => {
        const rand = seeded(z.name);
        const v = (co2Series[h] ?? 600) * (1.0 + rand(0, 0.25)) + 60 * (rand(0, 1) - 0.5);
        sum += Math.max(380, Math.min(1500, v));
      });
      out.push(sum / Math.max(1, zones.length));
    }
    return out;
  }, [zones, co2Series]);

  const avgPmSeries = useMemo<number[]>(() => {
    const hours = 24;
    const out: number[] = [];
    for (let h = 0; h < hours; h++) {
      let sum = 0;
      zones.forEach((z) => {
        const rand = seeded(z.name);
        const v = (pm25Series[h] ?? 12) * (1.0 + rand(0, 0.35)) + 4 * (rand(0, 1) - 0.5);
        sum += Math.max(0, Math.min(60, v));
      });
      out.push(sum / Math.max(1, zones.length));
    }
    return out;
  }, [zones, pm25Series]);
  const avgCo2Now = avgCo2Series[avgCo2Series.length - 1] ?? 0;
  const avgPmNow = avgPmSeries[avgPmSeries.length - 1] ?? 0;

  const co2Now = co2Series[co2Series.length - 1] ?? 0;
  const pm25Now = pm25Series[pm25Series.length - 1] ?? 0;

  // Return to default material for any DPM whose zone power is now <= 2 kW
  useEffect(() => {
    // If we have tracked active DPMs (floor+meter), prefer clearing by that mapping
    if (activeDpms && activeDpms.length) {
      let removed = false;
      setActiveDpms((prev) => {
        const next: typeof prev = [];
        for (const entry of prev) {
          const z = zonesAll.find((zz) => zz.name === entry.zone);
          if (z && (z.kw || 0) <= 2) {
            // Clear highlight in 3D once when condition met
            window.dispatchEvent(
              new CustomEvent('ems-return-default-dpm', { detail: { floor: entry.floor, meter: entry.meter } })
            );
            removed = true;
          } else {
            next.push(entry);
          }
        }
        // Only change state if list actually changed to avoid render loops
        return removed ? next : prev;
      });
      return;
    }
    // Fallback: legacy id-based return (no state changes here)
    zonesAll.forEach((z, idx) => {
      if ((z.kw || 0) <= 2) {
        window.dispatchEvent(new CustomEvent('ems-return-default-dpm', { detail: { id: idx + 1 } }));
      }
    });
  }, [zonesAll, activeDpms]);

  function fmtNum(n: number) {
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
    if (n >= 10_000) return Math.round(n / 1000) + 'k';
    if (n >= 1000) return (n / 1000).toFixed(2) + 'k';
    return n.toFixed(1);
  }

  // Helpers for time labels and statuses
  function indexOfMax(a: number[]): number {
    if (!a.length) return -1;
    let idx = 0;
    for (let i = 1; i < a.length; i++) if (a[i] > a[idx]) idx = i;
    return idx;
  }
  const hourLabel = (i: number) => `${String(i).padStart(2, '0')}:00`;
  const pMaxIdx = indexOfMax(powerSeries);
  const cMaxIdx = indexOfMax(co2Series);
  const pmMaxIdx = indexOfMax(pm25Series);

  function asStatus(label: string, color: string) { return { label, color }; }
  function powerStatus(v: number) {
    const pct = v / Math.max(1, contractKW); // vs dynamic contract
    if (pct <= 0.5) return asStatus('Excellent', '#10b981');
    if (pct <= 0.7) return asStatus('Good', '#22c55e');
    if (pct <= 0.85) return asStatus('Moderate', '#eab308');
    if (pct <= 1.0) return asStatus('Bad', '#f59e0b');
    return asStatus('Terrible', '#ef4444');
  }
  // Energy cost calcs (SGD $0.298 per kWh)
  const COST_RATE_SGD_PER_KWH = 0.298;
  const costNowPerHour = kwNow * COST_RATE_SGD_PER_KWH;
  const costToday = roomsTodayKWh * COST_RATE_SGD_PER_KWH;
  const fmtSGD = (n: number) => `S$${n.toFixed(2)}`;
  // Carbon emissions factor (kg CO₂e per kWh)
  const EMISSIONS_KG_PER_KWH = 0.408;
  const emissionsSeries = useMemo<number[]>(() => roomsPowerSeries.map((kwh) => kwh * EMISSIONS_KG_PER_KWH), [roomsPowerSeries]);
  const emissionsTodayKg = useMemo(() => emissionsSeries.reduce((a, b) => a + b, 0), [emissionsSeries]);
  
  // Heatmap state
  const [showHeatmap, setShowHeatmap] = useState(false);
  type HeatRow = { date: string; values: number[] };
  const heatmapData = useMemo<HeatRow[]>(() => {
    const days = 14; // last 14 days
    const out: HeatRow[] = [];
    const base = powerSeries.length === 24 ? powerSeries : Array.from({ length: 24 }, (_, h) => 80 + Math.max(0, Math.sin((h - 8) / 24 * Math.PI * 2)) * 200);
    const today = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const rand = seeded(iso);
      const dayScale = 0.7 + rand(0, 0.6); // daily amplitude
      const values = base.map((v, h) => {
        // shape toward business hours with some variation
        const hourBias = 0.85 + (h >= 8 && h <= 18 ? 0.4 : 0.0) + rand(0, 0.2);
        const kwh = (v / 60) * dayScale * hourBias; // approximate hourly kWh
        return Math.max(0.02, Math.round(kwh * 100) / 100);
      });
      out.push({ date: iso, values });
    }
    return out;
  }, [powerSeries]);
  const heatMin = useMemo(() => Math.min(...heatmapData.flatMap(r => r.values)), [heatmapData]);
  const heatMax = useMemo(() => Math.max(...heatmapData.flatMap(r => r.values)), [heatmapData]);
  function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }
  function hex(c: number) { return Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'); }
  function colorStop(t: number, c1: [number,number,number], c2: [number,number,number]) {
    return `#${hex(lerp(c1[0], c2[0], t))}${hex(lerp(c1[1], c2[1], t))}${hex(lerp(c1[2], c2[2], t))}`;
  }
  function heatColor(v: number) {
    const t = heatMax <= heatMin ? 0 : (v - heatMin) / (heatMax - heatMin);
    // gradient: light yellow -> orange -> red
    const a: [number,number,number] = [254, 249, 195]; // #fef9c3
    const b: [number,number,number] = [245, 158, 11];  // #f59e0b
    const c: [number,number,number] = [220, 38, 38];   // #dc2626
    if (t < 0.5) return colorStop(t / 0.5, a, b);
    return colorStop((t - 0.5) / 0.5, b, c);
  }

  // Respond to meter info queries from 3D scene and reply with current kW and cost
  useEffect(() => {
    function onQuery(ev: Event) {
      const detail = (ev as CustomEvent).detail as { floor?: number; meter?: 'A'|'B' } | undefined;
      if (!detail) return;
      const floor = detail.floor ?? zones[0]?.floor ?? 1;
      const z = zones.find((zz) => zz.floor === floor) || zones[0];
      const snap = zonesAll.find((s) => s.name === z?.name);
      const kw = typeof snap?.kw === 'number' ? snap!.kw : 1.2;
      const costPerHour = kw * COST_RATE_SGD_PER_KWH;
      const status = kw > 2 ? 'Overload' : 'Normal';
      window.dispatchEvent(new CustomEvent('ems-reply-dpm', { detail: { floor, meter: detail.meter, zone: z?.name, kw, costPerHour, currency: 'S$', status, ts: Date.now() } }));
    }
    window.addEventListener('ems-query-dpm', onQuery as EventListener);
    return () => window.removeEventListener('ems-query-dpm', onQuery as EventListener);
  }, [zones, zonesAll]);

  
  function co2Status(v: number) {
    if (v <= 600) return asStatus('Excellent', '#10b981');
    if (v <= 800) return asStatus('Good', '#22c55e');
    if (v <= 1000) return asStatus('Moderate', '#eab308');
    if (v <= 1200) return asStatus('Bad', '#f59e0b');
    return asStatus('Terrible', '#ef4444');
  }
  function pmStatus(v: number) {
    if (v <= 10) return asStatus('Excellent', '#10b981');
    if (v <= 15) return asStatus('Good', '#22c55e');
    if (v <= 25) return asStatus('Moderate', '#eab308');
    if (v <= 35) return asStatus('Bad', '#f59e0b');
    return asStatus('Terrible', '#ef4444');
  }

  // Aggregate IAQ score status helper (0..100; higher is better)
  function iaqScoreStatus(score: number) {
    if (score >= 85) return asStatus('Excellent', '#10b981');
    if (score >= 70) return asStatus('Good', '#22c55e');
    if (score >= 55) return asStatus('Moderate', '#eab308');
    if (score >= 40) return asStatus('Bad', '#f59e0b');
    return asStatus('Terrible', '#ef4444');
  }

  // (zones and helpers declared above)

  const worstZones = useMemo<ZoneSnapshot[]>(() => {
    const lastIdx = co2Series.length - 1;
    const prevIdx = Math.max(0, lastIdx - 1);
    const out: ZoneSnapshot[] = zones.map((z) => {
      const rand = seeded(z.name);
      const baseC = co2Series[lastIdx] ?? 600;
      // Increase sensitivity: bias per-zone CO2 upward based on a seeded weight
      const w = rand(0, 1); // 0..1
      let c = baseC * (0.95 + 0.6 * w) + rand(-40, 200 * (0.5 + w));
      c = Math.max(500, Math.min(1500, c));
      let p = (pm25Series[lastIdx] ?? 12) + rand(-4, 6);
      const t = 23.5 + rand(-0.8, 1.6);
      const h = 48 + rand(-6, 10);
      // DigitalPowerMeter usage target: keep below 2 kW by default
      let kw = 0.8 + rand(0, 1.0); // 0.8 .. 1.8 kW
      const ov = zoneOverrides[z.name];
      if (ov?.co2 !== undefined) c = ov.co2;
      if (ov?.pm25 !== undefined) p = ov.pm25;
      if (ov?.kw !== undefined) kw = ov.kw;
      const dc = (co2Series[lastIdx] ?? 0) - (co2Series[prevIdx] ?? 0) + rand(-20, 20);
      const trend: ZoneSnapshot['trend'] = dc > 15 ? 'up' : dc < -15 ? 'down' : 'flat';
      const iaq: ZoneSnapshot['iaq'] = c > 1200 || p > 35 ? 'crit' : c > 1000 || p > 25 ? 'warn' : 'ok';
      return { name: z.name, floor: z.floor, co2: Math.round(c), pm25: Math.round(p), temp: Math.round(t * 10) / 10, rh: Math.round(h), iaq, kw: Math.max(0, Math.round(kw)), trend };
    });
    // sort by severity then CO2 desc
    out.sort((a, b) => {
      const sev = (x: ZoneSnapshot) => (x.iaq === 'crit' ? 2 : x.iaq === 'warn' ? 1 : 0);
      const ds = sev(b) - sev(a);
      if (ds !== 0) return ds;
      return b.co2 - a.co2;
    });
    return out.slice(0, 5);
  }, [zones, co2Series, pm25Series, zoneOverrides]);

  const overallStatus = worstZones.some((z) => z.iaq === 'crit') ? '⛔' : worstZones.some((z) => z.iaq === 'warn') ? '⚠️' : 'OK';

  // Singapore clock and location
  // initialize to empty string so server and client render the same placeholder
  const [sgTime, setSgTime] = useState<string>("");
  const sgLocation = "Singapore Chinatown Point";

  useEffect(() => {
    // set immediately on client to avoid initial mismatch, then update every second
    const update = () =>
      setSgTime(
        new Date().toLocaleString("en-GB", {
          timeZone: "Asia/Singapore",
          weekday: "short",
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        })
      );

    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, []);

  // Weather (Open-Meteo) for Chinatown Point (lat/lon assumed)
  // Assumption: Chinatown Point coordinates approx 1.2846 N, 103.8440 E
  const SG_LAT = 1.2846;
  const SG_LON = 103.8440;

  const [weather, setWeather] = useState<{
    temp?: number;
    humidity?: number;
    rainProb?: number;
    updatedAt?: string;
  } | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  async function fetchWeather() {
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${SG_LAT}&longitude=${SG_LON}&hourly=temperature_2m,relativehumidity_2m,precipitation_probability&timezone=Asia%2FSingapore`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      // find current Singapore hour key like YYYY-MM-DDTHH:00
      const now = new Date();
      const nowSg = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Singapore" }));
      const yyyy = nowSg.getFullYear();
      const mm = String(nowSg.getMonth() + 1).padStart(2, "0");
      const dd = String(nowSg.getDate()).padStart(2, "0");
      const hh = String(nowSg.getHours()).padStart(2, "0");
      const hourKey = `${yyyy}-${mm}-${dd}T${hh}:00`;

      let temp: number | undefined;
      let humidity: number | undefined;
      let rainProb: number | undefined;

      if (data && data.hourly && Array.isArray(data.hourly.time)) {
        const idx = data.hourly.time.indexOf(hourKey);
        if (idx >= 0) {
          temp = data.hourly.temperature_2m?.[idx];
          humidity = data.hourly.relativehumidity_2m?.[idx];
          rainProb = data.hourly.precipitation_probability?.[idx];
        }
      }

      // fallback to current_weather.temp if available
      if (temp === undefined && data.current_weather && typeof data.current_weather.temperature === 'number') {
        temp = data.current_weather.temperature;
      }

      setWeather({ temp, humidity, rainProb, updatedAt: new Date().toISOString() });
    } catch (err: any) {
      setWeatherError(err?.message || String(err));
    } finally {
      setWeatherLoading(false);
    }
  }

  useEffect(() => {
    // fetch on mount and then every 10 minutes
    fetchWeather();
    const id = setInterval(fetchWeather, 10 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  // Ensure sensors are visible by default on load
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('ems-toggle-aqs', { detail: { on: true } }));
    window.dispatchEvent(new CustomEvent('ems-toggle-dpm', { detail: { on: true } }));
    // Ensure equipment overlays (if any) are visible too
    window.dispatchEvent(new CustomEvent('ems-toggle-hvac', { detail: { on: true } }));
    window.dispatchEvent(new CustomEvent('ems-toggle-pipes', { detail: { on: true } }));
  }, []);

  // Compute a display-friendly last sync time; updates when sgTime ticks
  const lastSync = useMemo(
    () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Singapore' }),
    [sgTime]
  );

  // ensure ThreeScene knows the initial pan lock state
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('ems-set-pan-locked', { detail: { locked: panLocked } }));
  }, []);

  // Trigger the "All" floor view on load so ThreeScene will position the camera correctly
  useEffect(() => {
    // set UI state and dispatch after a short tick to ensure ThreeScene has attached its listener
    const send = () => {
      setSelectedFloor('all');
      window.dispatchEvent(new CustomEvent('ems-show-floor', { detail: { floor: 'all' } }));
    };
    const id = setTimeout(send, 500);
    return () => clearTimeout(id);
  }, []);

  // emit aggregated HVAC power to 3D
  useEffect(() => {
    const hvacTotal = systems
      .filter((s) => s.id.startsWith("hvac") && s.enabled)
      .reduce((a, b) => a + b.value, 0);
    // normalize as scale: map [0..10kW] -> [0..3]
    const scale = clamp((hvacTotal / 10) * powerScale, 0, 3);
    window.dispatchEvent(new CustomEvent("ems-set-power", { detail: { value: scale } }));
  }, [systems, powerScale]);

  // simulation: random-walk the power values when running
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSystems((prev) =>
        prev.map((s) => {
          if (!s.enabled) return { ...s, value: 0 };
          // random walk
          const drift = (Math.random() - 0.5) * 0.2;
          const next = clamp(Number((s.value + drift).toFixed(2)), 0, 10);
          return { ...s, value: next };
        })
      );
    }, 1200);
    return () => clearInterval(id);
  }, [running]);

  // push city opacity changes to 3D
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ems-set-city-opacity", { detail: { value: cityOpacity } }));
  }, [cityOpacity]);

  // push cutout radius (in pixels) to 3D
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ems-set-cut-radius", { detail: { value: cutRadius } }));
  }, [cutRadius]);

  // push city grey toggle
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ems-set-city-grey", { detail: { on: cityGrey } }));
  }, [cityGrey]);

  // push city white toggle
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("ems-set-city-white", { detail: { on: cityWhite } }));
  }, [cityWhite]);

  function toggleSystem(id: string) {
    setSystems((prev) => prev.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s)));
    const sys = systems.find((x) => x.id === id);
    if (sys && sys.id.startsWith("hvac")) {
      // also toggle visibility in 3D
      window.dispatchEvent(new CustomEvent("ems-toggle-hvac", { detail: { on: !(sys && sys.enabled) } }));
    }
    if (sys && sys.id === "pumps") {
      window.dispatchEvent(new CustomEvent("ems-toggle-pipes", { detail: { on: !(sys && sys.enabled) } }));
    }
  }

  const totalKW = systems.reduce((a, b) => a + (b.enabled ? b.value : 0), 0);

  // alert detection when systems change
  useEffect(() => {
    if (!alertsEnabled) {
      // clear alerts
      Object.keys(activeAlerts).forEach((id) => {
        window.dispatchEvent(new CustomEvent("ems-alert", { detail: { id, active: false } }));
      });
      setActiveAlerts({});
      return;
    }

    const threshold = 7; // kW threshold for overload
    const overloaded = systems.filter((s) => s.id.startsWith("hvac") && s.enabled && s.value > threshold);
    // mark new alerts
    const newAlerts: Record<string, string> = { ...activeAlerts };

    // add alerts
    overloaded.forEach((s) => {
      if (!newAlerts[s.id]) {
        newAlerts[s.id] = `Overload: ${s.value.toFixed(2)} kW`;
        window.dispatchEvent(new CustomEvent("ems-alert", { detail: { id: s.id, active: true, message: newAlerts[s.id] } }));
      }
    });

    // clear resolved
    Object.keys(newAlerts).forEach((id) => {
      const still = overloaded.find((s) => s.id === id);
      if (!still) {
        window.dispatchEvent(new CustomEvent("ems-alert", { detail: { id, active: false } }));
        delete newAlerts[id];
      }
    });

    setActiveAlerts(newAlerts);
  }, [systems, alertsEnabled]);

  // simulation toggle to force an overload on hvac-1
  useEffect(() => {
    let prevVal: number | undefined;
    if (simulateIssue) {
      setSystems((prev) => prev.map((s) => {
        if (s.id === "hvac-1") {
          prevVal = s.value;
          return { ...s, value: 8.8, enabled: true };
        }
        return s;
      }));
    }

    return () => {
      // restore previous value when simulation stops
      if (typeof prevVal !== "undefined") {
        setSystems((prev) => prev.map((s) => (s.id === "hvac-1" ? { ...s, value: prevVal ?? 4.2 } : s)));
      }
    };
  }, [simulateIssue]);

  const [activeDpm, setActiveDpm] = useState<{ id?: number; zone: string; floor?: number; meter?: 'A'|'B' } | null>(null);
  // Track which (floor+meter) combinations have been simulated to avoid repeats
  const [simulatedDpmKeys, setSimulatedDpmKeys] = useState<string[]>([]);
  // When zones list changes (e.g., model sync), reset the simulated set
  useEffect(() => { setSimulatedDpmKeys([]); }, [zones]);
  const availableDpmKeys = useMemo(() => {
    const floors = Array.from(new Set(zones.map(z => z.floor))).sort((a,b)=>a-b);
    const out: string[] = [];
    floors.forEach(f => { out.push(`F${f}-A`, `F${f}-B`); });
    return out;
  }, [zones]);
  const remainingDpmKeys = useMemo(() => {
    const sim = new Set(simulatedDpmKeys);
    return availableDpmKeys.filter(k => !sim.has(k));
  }, [availableDpmKeys, simulatedDpmKeys]);
  const allDpmsSimulated = remainingDpmKeys.length === 0;

  function simulateRandomDpmOverload() {
    if (allDpmsSimulated) return;
    // Choose an un-used (floor+meter)
    const choiceIdx = Math.floor(Math.random() * Math.max(1, remainingDpmKeys.length));
    const key = remainingDpmKeys[choiceIdx]; // format F{floor}-{A|B}
    const m = key.match(/^F(\d+)-([AB])$/);
    const floor = m ? parseInt(m[1], 10) : (zones[0]?.floor ?? 1);
    const meter = (m ? m[2] : 'A') as 'A'|'B';
    // Pick a representative zone on that floor for labeling
    const zForFloor = zones.find(z => z.floor === floor) || zones[0];
    const zname = zForFloor?.name || `L${floor}`;
    const ts = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const msg = `${ts} Digital meter ${meter} in ${zname} overload ≥ 2 kW`;
    setUiAlerts((prev) => [msg, ...prev].slice(0, 6));
    window.dispatchEvent(new CustomEvent('ems-alert', { detail: { id: `dpm-${floor}-${meter}`, active: true, message: msg } }));
    // Boost only this zone's power so UI (worst zones) matches the highlighted meter's floor
    setZoneOverrides((prev) => ({
      ...prev,
      [zname]: { ...(prev[zname] || {}), kw: Number((2.4 + Math.random() * 0.8).toFixed(2)) },
    }));
    // Ask 3D to highlight the DPM sensor by (floor, meter) for a reliable match
    window.dispatchEvent(new CustomEvent('ems-highlight-dpm', { detail: { floor, meter, color: 0xff0000 } }));
    setActiveDpm({ zone: zname, floor, meter });
    // Track active DPM highlight so we can auto-clear when zone power drops <= 2 kW
    setActiveDpms((prev) => [...prev, { floor, meter, zone: zname }]);
    // Remember this (floor+meter) so we don't pick it again
    setSimulatedDpmKeys((prev) => Array.from(new Set([...prev, `F${floor}-${meter}`])));
  }

  // Clicking an alert should focus the related floor if we can infer it
  function onAlertClick(text: string) {
    // Try to match by zone name first
    let targetFloor: number | null = null;
    for (const z of zones) {
      if (text.includes(z.name)) { targetFloor = z.floor; break; }
    }
    // Fallback: parse L<digit> (e.g., L3)
    if (targetFloor === null) {
      const m = text.match(/\bL(\d)\b/);
      if (m) targetFloor = parseInt(m[1], 10);
    }
    if (targetFloor !== null) {
      setSelectedFloor(targetFloor as number);
      window.dispatchEvent(new CustomEvent('ems-show-floor', { detail: { floor: targetFloor } }));
    }
  }

  function simulateBadAir() {
    const zi = Math.floor(Math.random() * Math.max(1, zones.length));
    const z = zones[zi];
    const zname = z?.name || 'Unknown';
    const floor = z?.floor ?? 1;
    // set high CO₂ and PM₂.₅ for this zone
    const co2 = 1300 + Math.round(Math.random() * 200);
    const pm = 35 + Math.round(Math.random() * 20);
    setZoneOverrides((prev) => ({
      ...prev,
      [zname]: { ...(prev[zname] || {}), co2, pm25: pm },
    }));
    const ts = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const msg = `${ts} IAQ high in ${zname} (CO₂ ≥1000 ppm / PM₂.₅ ≥25µg/m³)`;
    setUiAlerts((prev) => [msg, ...prev].slice(0, 6));
    // Ask 3D to highlight the corresponding AirQualitySensor on the same floor
    window.dispatchEvent(new CustomEvent('ems-highlight-aqs', { detail: { floor, color: 0xf59e0b } }));
  }

  return (
    <>
      {/* Top black bar with Singapore date/time and location */}
      <div
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          height: 44,
          background: "rgba(0,0,0,0.7)",
          // translucent text layer
          color: "#fff",
          // backdrop blur for frosted effect
          backdropFilter: "blur(6px)",
          WebkitBackdropFilter: "blur(6px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 18px",
          zIndex: 60,
          fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial",
          fontSize: 13,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden>
            <path d="M12 2C8.686 2 6 4.686 6 8c0 5.25 6 12 6 12s6-6.75 6-12c0-3.314-2.686-6-6-6zm0 8.25A2.25 2.25 0 1 1 12 5.75a2.25 2.25 0 0 1 0 4.5z" fill="#fff" />
          </svg>
          <span>{sgLocation}</span>
        </div>



        <div style={{ opacity: 0.95, display: 'flex', gap: 12, alignItems: 'center' }}>
          <div>{sgTime ? `${sgTime} SGT` : '-'}</div>
          <div style={{ fontSize: 13, opacity: 0.9 }}>
            {weatherLoading ? (
              "…"
            ) : weatherError ? (
              "Err"
            ) : weather ? (
              <span>
                {typeof weather.temp === 'number' ? `${Math.round(weather.temp)}°C` : '—'} ·
                {typeof weather.rainProb === 'number' ? ` ${Math.round(weather.rainProb)}% chance` : ' —'} ·
                {typeof weather.humidity === 'number' ? ` ${Math.round(weather.humidity)}%` : ' —'}
              </span>
            ) : (
              '—'
            )}
          </div>
        </div>
      </div>

     

      <aside className="ems-scroll"
        style={{
          position: "fixed",
          left: isMobile ? 0 : 18,
          top: isMobile ? 0 : 64,
          width: isMobile ? '100vw' : "min(420px, 46vw)",
          maxWidth: isMobile ? '100vw' : "96vw",
          height: isMobile ? '100vh' : 'auto',
          background: "rgba(0,0,0,0.7)",
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: ('blur(8px)' as any),
          border: '1px solid rgba(255,255,255,0.06)',
          boxShadow: "0 12px 40px rgba(0,0,0,0.6)",
          borderRadius: isMobile ? 0 : 12,
          padding: 16,
          zIndex: isMobile ? 3000 : 40,
          color: '#fff',
          maxHeight: isMobile ? '100vh' : 'calc(100vh - 96px)',
          overflowY: 'auto',
          overflowX: 'hidden',
          fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial",
          display: isMobile && !leftOpen ? 'none' : 'block',
        }}
      >
        {isMobile ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <div style={{ fontSize: 13, color: '#cbd5e1' }}>Overview</div>
            <button
              aria-label="Close"
              onClick={() => setLeftOpen(false)}
              style={{ width: 32, height: 32, borderRadius: 999, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#e5e7eb', cursor: 'pointer' }}
            >
              ×
            </button>
          </div>
        ) : null}
        {/* Top status/filter bar (minimal) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {/* <Pill>Site ▾</Pill>
            <Pill>Today ▾</Pill> */}
            {/* <Pill color="rgba(16,185,129,0.18)" text="#d1fae5">
              <Dot color={overallStatus === '⛔' ? '#ef4444' : overallStatus === '⚠️' ? '#f59e0b' : '#10b981'} />
              <span style={{ color: '#ecfeff' }}>Status</span>
              <span style={{ opacity: 0.9 }}>{overallStatus}</span>
            </Pill> */}
          </div>
          <div style={{ fontSize: 12, color: '#cbd5e1' }}>Last sync {lastSync}</div>
        </div>

        {/* KPIs (clean, end-user friendly) */}
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontSize: 12, color: '#cbd5e1' }}>Power</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          {/* Energy Consumption (Now) */}
          <div style={{ border: '1px solid rgba(255,255,255,0.06)', borderRadius: 12, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: 12, color: '#cbd5e1' }}>Energy Consumption</div>
              {(() => { const st = powerStatus(kwNow); return (
                <Pill color="rgba(255,255,255,0.06)" text="#e5e7eb"><Dot color={st.color} /><span>{st.label}</span></Pill>
              ); })()}
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{kwNow.toFixed(1)} kW</div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>≈ {fmtSGD(costNowPerHour)}/hr @ S$0.298/kWh</div>
            <div style={{ marginTop: 8 }}>
              <Sparkline
                data={powerSeries}
                width={360}
                height={72}
                color="#60a5fa"
                yMin={60}
                yMax={380}
                spikeAtIdx={pMaxIdx}
                showXTicks
                xTickStep={6}
                xTickLabel={(i)=>`${String(i).padStart(2,'0')}:00`}
                bottomLabelSpace={30}
              />
            </div>
          </div>

          {/* Total Energy Consumption (Today) */}
          <div style={{ border: '1px solid rgba(255,255,255,0.06)', borderRadius: 12, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 12, color: '#cbd5e1' }}>Total Energy Consumption</div>
              <button
                onClick={() => setShowHeatmap(true)}
                style={{
                  padding: '6px 10px',
                  fontSize: 12,
                  borderRadius: 6,
                  background: 'rgba(255,255,255,0.06)',
                  color: '#e5e7eb',
                  border: '1px solid rgba(255,255,255,0.12)',
                  cursor: 'pointer'
                }}
              >
                Heatmap
              </button>
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{fmtNum(roomsTodayKWh)} kWh</div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>Cost Today ≈ {fmtSGD(costToday)}</div>
            <div style={{ marginTop: 8 }}>
              <Sparkline
                data={totalEnergySeries}
                width={200}
                height={56}
                color="#4ade80"
                yMin={0}
                yMax={Math.max(1, roomsTodayKWh)}
                showXTicks
                xTickStep={6}
                xTickLabel={(i)=>`${String(i).padStart(2,'0')}:00`}
                bottomLabelSpace={18}
              />
            </div>
            <div style={{ marginTop: 8, fontSize: 11, color: '#94a3b8' }}>Cumulative 24h</div>
          </div>
          </div>

          <div style={{ fontSize: 12, color: '#cbd5e1' }}>IAQ</div>
          {/* Carbon Emissions (derived from power) — full width above IAQ */}
          <div style={{ border: '1px solid rgba(255,255,255,0.06)', borderRadius: 12, padding: 12, marginTop: 2 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: '#cbd5e1' }}>Carbon Emissions (kg CO₂e)</span>
              <Pill color="rgba(255,255,255,0.06)" text="#e5e7eb">
                <Dot color="#f97316" />
                <span>{emissionsTodayKg.toFixed(1)} kg Today</span>
              </Pill>
            </div>
            <div style={{ marginTop: 8 }}>
              <Sparkline
                data={emissionsSeries}
                width={360}
                height={72}
                color="#f97316"
                yMin={0}
                yMax={Math.max(1, Math.max(...emissionsSeries))}
                showXTicks
                xTickStep={6}
                xTickLabel={(i)=>`${String(i).padStart(2,'0')}:00`}
                bottomLabelSpace={30}
              />
            </div>
            <div style={{ marginTop: 8, fontSize: 11, color: '#94a3b8' }}>Assumes grid factor {EMISSIONS_KG_PER_KWH} kg CO₂e/kWh</div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>

          {/* CO2 */}
          <div style={{ border: '1px solid rgba(255,255,255,0.06)', borderRadius: 12, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: '#cbd5e1' }}>Avg CO₂ (rooms)</span>
              {(() => { const st = co2Status(avgCo2Now); return (
                <Pill color="rgba(255,255,255,0.06)" text="#e5e7eb"><Dot color={st.color} /><span>{st.label}</span></Pill>
              ); })()}
            </div>
            <div style={{ fontSize: 12, color: '#e5e7eb' }}>{Math.round(avgCo2Now)} ppm</div>
            <div style={{ marginTop: 8 }}>
              <Sparkline data={avgCo2Series} width={200} height={56} color="#22c55e" yMin={380} yMax={1500} spikeAtIdx={cMaxIdx} showXTicks xTickStep={6} xTickLabel={(i)=>`${String(i).padStart(2,'0')}:00`} bottomLabelSpace={18} />
            </div>
          </div>

          {/* PM2.5 */}
          <div style={{ border: '1px solid rgba(255,255,255,0.06)', borderRadius: 12, padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: '#cbd5e1' }}>Avg PM₂.₅ (rooms)</span>
              {(() => { const st = pmStatus(avgPmNow); return (
                <Pill color="rgba(255,255,255,0.06)" text="#e5e7eb"><Dot color={st.color} /><span>{st.label}</span></Pill>
              ); })()}
            </div>
            <div style={{ fontSize: 12, color: '#e5e7eb' }}>{Math.round(avgPmNow)} µg/m³</div>
            <div style={{ marginTop: 8 }}>
              <Sparkline data={avgPmSeries} width={200} height={56} color="#eab308" yMin={0} yMax={50} spikeAtIdx={pmMaxIdx} showXTicks xTickStep={6} xTickLabel={(i)=>`${String(i).padStart(2,'0')}:00`} bottomLabelSpace={18} />
            </div>
          </div>
          </div>
        </div>

        {/* Trends removed per request to give vertical space to KPI graphs */}

        {/* Worst zones (clean list) */}
        <div style={{ marginTop: 12, border: '1px solid rgba(255,255,255,0.06)', borderRadius: 12, padding: 12 }}>
          <div style={{ fontSize: 12, color: '#cbd5e1', marginBottom: 8 }}>Worst zones</div>
          <div style={{ display: 'grid', gap: 8 }}>
            {worstZones.map((z) => {
              const zr = seeded(z.name);
              // Bias toward moderate/worse by lifting baseline
              const seriesC = co2Series.map((v, i) => Math.max(380, Math.min(1500, v * (1.0 + zr(0, 0.25)) + 60)));
              const seriesP = pm25Series.map((v, i) => Math.max(0, Math.min(60, v * (1.0 + zr(0, 0.35)) + 4)));
              // Per-zone power sparkline: keep within ~0.4..1.8 kW for DPM
              const seriesKW = powerSeries.map((v)=> {
                const val = (v/60) * (0.9 + zr(0,0.2));
                return Math.max(0.4, Math.min(1.8, val));
              });
              const co2SpikeIdx = seriesC.map((v, i) => ({ v, i })).filter(o => o.v > 1000).map(o => o.i);
              const pmSpikeIdx = seriesP.map((v, i) => ({ v, i })).filter(o => o.v > 25).map(o => o.i);
              const stC = co2Status(z.co2);
              const stP = pmStatus(z.pm25);
              const statusRank = (s: string) => ({ 'Excellent': 0, 'Good': 1, 'Moderate': 2, 'Bad': 3, 'Terrible': 4 }[s] ?? 2);
              const worse = statusRank(stC.label) >= statusRank(stP.label) ? stC : stP;
              return (
                <div
                  key={`${z.name}-${z.floor}`}
                  onClick={() => { setSelectedFloor(z.floor); window.dispatchEvent(new CustomEvent('ems-show-floor', { detail: { floor: z.floor } })); }}
                  style={{ display: 'grid', gridTemplateColumns: '1fr', rowGap: 6, cursor: 'pointer' }}
                  title={`Go to floor F${z.floor}`}
                >
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ fontWeight: 600 }}>{z.name}</div>
                      <Pill>F{z.floor}</Pill>
                      <Pill><Dot color={worse.color} /><span>{worse.label}</span></Pill>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 10, alignItems: 'center', marginTop: 4 }}>
                      <div style={{ display: 'grid', gap: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: '#cbd5e1' }}>
                          <span>CO₂</span>
                          <span>{z.co2} ppm</span>
                        </div>
                        {(() => { const st = co2Status(z.co2); const idx = { 'Excellent': 0, 'Good': 1, 'Moderate': 2, 'Bad': 3, 'Terrible': 4 }[st.label] ?? 2; return (
                          <input type="range" min={0} max={4} step={1} readOnly value={idx} style={{ width: '100%', accentColor: st.color as any }} />
                        ); })()}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: '#cbd5e1' }}>
                          <span>PM₂.₅</span>
                          <span>{z.pm25} µg/m³</span>
                        </div>
                        {(() => { const st = pmStatus(z.pm25); const idx = { 'Excellent': 0, 'Good': 1, 'Moderate': 2, 'Bad': 3, 'Terrible': 4 }[st.label] ?? 2; return (
                          <input type="range" min={0} max={4} step={1} readOnly value={idx} style={{ width: '100%', accentColor: st.color as any }} />
                        ); })()}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

      </aside>

      {/* bottom-center fixed panel (moved out of the left aside so it's at page level) */}
      <div style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: 18, zIndex: 45, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
       

        <div style={{ display: 'flex', gap: 8 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              onClick={() => {
                setSelectedFloor(n);
                window.dispatchEvent(new CustomEvent('ems-show-floor', { detail: { floor: n } }));
              }}
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                background: selectedFloor === n ? '#fff' : 'rgba(0,0,0,0.7)',
                color: selectedFloor === n ? '#111827' : '#fff',
                border: selectedFloor === n ? '1px solid rgba(0,0,0,0.08)' : '1px solid rgba(255,255,255,0.06)',
                boxShadow: selectedFloor === n ? '0 6px 14px rgba(0,0,0,0.6)' : 'none',
              }}
            >
              {`F${n}`}
            </button>
          ))}
          <button
            onClick={() => {
              setSelectedFloor('all');
              window.dispatchEvent(new CustomEvent('ems-show-floor', { detail: { floor: 'all' } }));
            }}
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              background: selectedFloor === 'all' ? '#fff' : 'rgba(0,0,0,0.7)',
              color: selectedFloor === 'all' ? '#111827' : '#fff',
              border: selectedFloor === 'all' ? '1px solid rgba(0,0,0,0.08)' : '1px solid rgba(255,255,255,0.06)',
              boxShadow: selectedFloor === 'all' ? '0 6px 14px rgba(0,0,0,0.6)' : 'none',
            }}
          >
            All
          </button>
        </div>
      </div>

      {/* Right-side Alerts panel (dark/blur) */}
      <aside
        style={{
          position: 'fixed',
          right: isMobile ? 0 : 18,
          top: isMobile ? (alertsOpen ? 105 : 0) : 64,
          width: isMobile ? '92vw' : 300,
          maxWidth: isMobile ? '92vw' : '38vw',
          background: 'rgba(0,0,0,0.7)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: ('blur(8px)' as any),
          border: '1px solid rgba(255,255,255,0.06)',
          boxShadow: '0 12px 40px rgba(0,0,0,0.6)',
          borderRadius: 12,
          padding: 16,
          zIndex: isMobile ? 3000 : 42,
          color: '#fff',
          fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial",
          display: isMobile && !alertsOpen ? 'none' : 'block',
        }}
      >
        {isMobile ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Alerts</div>
            <button aria-label="Close" onClick={() => setAlertsOpen(false)} style={{ width: 28, height: 28, borderRadius: 999, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#e5e7eb', cursor: 'pointer' }}>×</button>
          </div>
        ) : (
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Alerts</div>
        )}
        <div style={{ display: 'grid', gap: 8, fontSize: 13 }}>
          {uiAlerts.map((a, idx) => (
            <div key={idx} onClick={() => onAlertClick(a)} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }} title="Show affected floor">
              <Dot color="#ef4444" />
              <span>{a}</span>
            </div>
          ))}
        </div>
      </aside>

      {/* Right-side quick actions: merged into a single 2x2 grid */}
      <aside
        style={{
          position: "fixed",
          right: isMobile ? 0 : 18,
          bottom: isMobile ? (quickOpen ? 155 : 0) : 18,
          width: isMobile ? '92vw' : 300,
          maxWidth: isMobile ? '92vw' : "38vw",
          background: 'rgba(0,0,0,0.7)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: ('blur(8px)' as any),
          border: '1px solid rgba(255,255,255,0.06)',
          boxShadow: '0 12px 40px rgba(0,0,0,0.6)',
          borderRadius: 12,
          padding: 16,
          zIndex: isMobile ? 3000 : 40,
          fontFamily: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial",
          color: '#fff',
          display: isMobile && !quickOpen ? 'none' : 'block',
        }}
      >
        {isMobile ? (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Quick Actions</div>
            <button aria-label="Close" onClick={() => setQuickOpen(false)} style={{ width: 28, height: 28, borderRadius: 999, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#e5e7eb', cursor: 'pointer' }}>×</button>
          </div>
        ) : null}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button
            onClick={() => setCityWhite((v) => !v)}
            style={{
              width: '100%',
              padding: '12px',
              fontSize: 14,
              borderRadius: 8,
              background: 'transparent',
              color: '#fff',
              border: '1px solid rgba(255,255,255,0.12)',
              cursor: 'pointer',
              height: '120px'
            }}
          >
            City: {cityWhite ? 'White' : 'Colored'}
          </button>
          <button
            onClick={simulateBadAir}
            style={{
              width: '100%',
              padding: '12px',
              fontSize: 14,
              borderRadius: 8,
              background: '#f59e0b',
              color: '#111827',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            Simulate bad air
          </button>
          <button
            onClick={simulateRandomDpmOverload}
            disabled={allDpmsSimulated || availableDpmKeys.length === 0}
            title={allDpmsSimulated ? 'All meters simulated' : ''}
            style={{
              width: '100%',
              padding: '12px',
              fontSize: 14,
              borderRadius: 8,
              background: allDpmsSimulated ? 'rgba(239,68,68,0.4)' : '#ef4444',
              color: '#fff',
              border: 'none',
              cursor: allDpmsSimulated ? 'not-allowed' : 'pointer',
              opacity: allDpmsSimulated ? 0.6 : 1,
              height: '120px'
            }}
          >
            {allDpmsSimulated ? 'All meters simulated' : 'Simulate power overload'}
          </button>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('ems-toggle-assets'))}
            style={{
              width: '100%',
              padding: '12px',
              fontSize: 14,
              borderRadius: 8,
              background: '#111827',
              color: '#fff',
              border: 'none',
              cursor: 'pointer'
            }}
          >
            Assets
          </button>
        </div>
      </aside>

      {showHeatmap ? (
        <div
          className="ems-scroll"
          style={{ position: 'fixed', inset: 0, zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowHeatmap(false); }}
        >
          <div
            style={{ background: 'rgba(2,6,23,0.95)', color: '#e5e7eb', borderRadius: 12, border: '1px solid rgba(255,255,255,0.08)', boxShadow: '0 20px 60px rgba(0,0,0,0.6)', padding: 16, maxWidth: '94vw', width: 'min(1100px, 94vw)', maxHeight: '90vh', overflow: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 16 }}>Power Consumption Heatmap</div>
              <button onClick={() => setShowHeatmap(false)} aria-label="Close" style={{ width: 32, height: 32, borderRadius: 999, background: 'transparent', color: '#e5e7eb', border: '1px solid rgba(255,255,255,0.2)', cursor: 'pointer' }}>×</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <div style={{ fontSize: 12, color: '#fca5a5' }}>kWh</div>
              <div style={{ flex: 1, height: 10, borderRadius: 999, background: 'linear-gradient(90deg,#fef9c3,#f59e0b,#dc2626)' }} />
              <div style={{ fontSize: 12, color: '#94a3b8' }}>{heatMin.toFixed(2)}</div>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>{heatMax.toFixed(2)}</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '120px repeat(24, 1fr)', gap: 4, alignItems: 'center', marginBottom: 6 }}>
              <div></div>
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} style={{ fontSize: 11, color: '#cbd5e1', textAlign: 'center' }}>{`${h}:00`}</div>
              ))}
            </div>
            <div style={{ display: 'grid', gap: 4 }}>
              {heatmapData.map((row) => (
                <div key={row.date} style={{ display: 'grid', gridTemplateColumns: '120px repeat(24, 1fr)', gap: 4, alignItems: 'center' }}>
                  <div style={{ fontSize: 12, color: '#cbd5e1' }}>{row.date}</div>
                  {row.values.map((v, i) => (
                    <div key={i} title={`${row.date} ${String(i).padStart(2,'0')}:00 — ${v.toFixed(2)} kWh`} style={{ height: 22, borderRadius: 4, background: heatColor(v), border: '1px solid rgba(0,0,0,0.06)' }} />
                  ))}
                </div>
              ))}
            </div>
          </div>

          
        </div>
      ) : null}

      {/* Mobile drawer toggles */}
      {isMobile ? (
        <>
          {/* Left drawer toggle */}
          <button
            onClick={() => { setLeftOpen(true); setAlertsOpen(false); setQuickOpen(false); }}
            aria-label="Open menu"
            style={{ position: 'fixed', left: 12, top: 60, zIndex: 2100, width: 40, height: 40, borderRadius: 999, background: 'rgba(0,0,0,0.75)', color: '#e5e7eb', border: '1px solid rgba(255,255,255,0.18)', cursor: 'pointer' }}
          >
            ☰
          </button>
          {/* Alerts drawer toggle with red dot when alerts present */}
          <button
            onClick={() => setAlertsOpen((v) => !v)}
            aria-label="Alerts"
            style={{ position: 'fixed', right: 12, top: 60, zIndex: 2100, width: 40, height: 40, borderRadius: 999, background: 'rgba(0,0,0,0.75)', color: '#e5e7eb', border: '1px solid rgba(255,255,255,0.18)', cursor: 'pointer' }}
          >
            🔔
            {hasAlerts ? (
              <span style={{ position: 'absolute', right: 6, top: 6, width: 8, height: 8, background: '#ef4444', borderRadius: 999 }} />
            ) : null}
          </button>
          {/* Quick actions drawer toggle */}
          <button
            onClick={() => setQuickOpen((v) => !v)}
            aria-label="Quick actions"
            style={{ position: 'fixed', right: 12, bottom: 100, zIndex: 2100, width: 44, height: 44, borderRadius: 999, background: 'rgba(0,0,0,0.75)', color: '#e5e7eb', border: '1px solid rgba(255,255,255,0.18)', cursor: 'pointer' }}
          >
            ▦
          </button>
        </>
      ) : null}
    </>
  );
}
