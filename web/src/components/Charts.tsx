import { useEffect, useRef, useState, type ReactNode } from "react";

/** Width of the chart's box, so the SVG is drawn at its real size and text stays at its real size. */
function useWidth(fallback = 720) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((entries) => {
      const width = Math.round(entries[0].contentRect.width);
      if (width > 0) setW(Math.max(320, width));
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

interface Tip {
  x: number;
  y: number;
  title: string;
  lines: string[];
}

function Tooltip({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  return (
    <div className="tooltip" style={{ left: tip.x, top: tip.y }} role="status">
      <div className="t">{tip.title}</div>
      {tip.lines.map((l, i) => (
        <div key={i}>{l}</div>
      ))}
    </div>
  );
}

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  values: (number | null)[];
  detail?: string[];
}

/** Lines over an ordinal x axis, y from 0 to 1, direct labels at the end of each line. */
export function LineChart({ series, xLabels, yLabel, format = (v: number) => v.toFixed(2), height = 280 }: { series: LineSeries[]; xLabels: string[]; yLabel: string; format?: (v: number) => string; height?: number }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const [ref, W] = useWidth();
  const H = height;
  const m = { l: 46, r: W < 560 ? 20 : 200, t: 24, b: 40 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const x = (i: number) => m.l + (xLabels.length === 1 ? iw / 2 : (i * iw) / (xLabels.length - 1));
  const y = (v: number) => m.t + ih - v * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  // Spread end labels so they never collide.
  const ends = series
    .map((s) => {
      const last = [...s.values].reverse().find((v) => v !== null) ?? 0;
      return { key: s.key, y: y(last), label: s.label, color: s.color };
    })
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16;
  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={yLabel}>
        <g className="grid">
          {ticks.map((t) => (
            <line key={t} x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <g className="axis">
          {ticks.map((t) => (
            <text key={t} x={m.l - 8} y={y(t) + 4} textAnchor="end">
              {format(t)}
            </text>
          ))}
          {xLabels.map((l, i) => (
            <text key={l} x={x(i)} y={H - 14} textAnchor="middle">
              {l}
            </text>
          ))}
          <text x={m.l} y={10} className="label">
            {yLabel}
          </text>
        </g>
        {series.map((s) => {
          const pts = s.values.map((v, i) => (v === null ? null : { x: x(i), y: y(v), v, i })).filter(Boolean) as { x: number; y: number; v: number; i: number }[];
          return (
            <g key={s.key}>
              <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
              {pts.map((p) => (
                <g key={p.i}>
                  <circle cx={p.x} cy={p.y} r={5} fill={s.color} stroke="#fff" strokeWidth={2} />
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={14}
                    fill="transparent"
                    onMouseEnter={(e) => {
                      const svg = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                      setTip({ x: (p.x / W) * svg.width, y: (p.y / H) * svg.height, title: `${s.label}, ${xLabels[p.i]}`, lines: [`${yLabel}: ${format(p.v)}`, ...(s.detail?.[p.i] ? [s.detail[p.i]] : [])] });
                    }}
                  />
                </g>
              ))}
            </g>
          );
        })}
        {W >= 560 && ends.map((e) => (
          <g key={e.key}>
            <circle cx={m.l + iw + 14} cy={e.y - 4} r={4} fill={e.color} />
            <text x={m.l + iw + 24} y={e.y} className="label">
              {e.label}
            </text>
          </g>
        ))}
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}

export interface BarRow {
  label: string;
  value: number;
  note?: string;
  highlight?: boolean;
}

/** Horizontal bars for one measure; the value is printed at the end of each bar. */
export function BarChart({ rows, max, format, color = "var(--series-1)", label }: { rows: BarRow[]; max?: number; format: (v: number) => string; color?: string; label: string }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const [ref, W] = useWidth();
  const rowH = 30;
  const m = { l: Math.min(280, W * 0.42), r: 70, t: 6, b: 6 };
  const H = m.t + m.b + rows.length * rowH;
  const top = max ?? Math.max(...rows.map((r) => r.value), 1e-9);
  const iw = W - m.l - m.r;
  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label}>
        {rows.map((r, i) => {
          const y0 = m.t + i * rowH;
          const w = Math.max(2, (r.value / top) * iw);
          return (
            <g key={r.label}>
              <text x={m.l - 10} y={y0 + rowH / 2 + 4} textAnchor="end" className="label" style={{ fontWeight: r.highlight ? 700 : 400 }}>
                {r.label.length > 38 ? `${r.label.slice(0, 37)}…` : r.label}
              </text>
              <rect x={m.l} y={y0 + 6} width={w} height={rowH - 12} rx={4} fill={color} opacity={r.highlight ? 1 : 0.78} />
              <text x={m.l + w + 6} y={y0 + rowH / 2 + 4} className="label">
                {format(r.value)}
              </text>
              <rect
                x={0}
                y={y0}
                width={W}
                height={rowH}
                fill="transparent"
                onMouseEnter={(e) => {
                  const svg = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                  setTip({ x: ((m.l + w) / W) * svg.width, y: (y0 / H) * svg.height + 6, title: r.label, lines: [`${label}: ${format(r.value)}`, ...(r.note ? [r.note] : [])] });
                }}
              />
            </g>
          );
        })}
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}

export interface Point {
  label: string;
  x: number;
  y: number;
  note?: string;
}

/** Quality against cost, cost on a log scale, every point labeled. */
export function Scatter({ points, xLabel, yLabel, formatX, formatY }: { points: Point[]; xLabel: string; yLabel: string; formatX: (v: number) => string; formatY: (v: number) => string }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const [ref, W] = useWidth();
  const H = 320;
  const m = { l: 52, r: 110, t: 24, b: 46 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const xs = points.map((p) => Math.max(p.x, 1e-5));
  const lo = Math.floor(Math.log10(Math.min(...xs)));
  const hi = Math.ceil(Math.log10(Math.max(...xs)));
  const span = Math.max(hi - lo, 1);
  const x = (v: number) => m.l + ((Math.log10(Math.max(v, 1e-5)) - lo) / span) * iw;
  const y = (v: number) => m.t + ih - v * ih;
  const yTicks = [0, 0.25, 0.5, 0.75, 1];
  const xTicks = Array.from({ length: span + 1 }, (_, i) => 10 ** (lo + i));
  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${yLabel} against ${xLabel}`}>
        <g className="grid">
          {yTicks.map((t) => (
            <line key={t} x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} />
          ))}
          {xTicks.map((t) => (
            <line key={t} x1={x(t)} x2={x(t)} y1={m.t} y2={m.t + ih} />
          ))}
        </g>
        <g className="axis">
          {yTicks.map((t) => (
            <text key={t} x={m.l - 8} y={y(t) + 4} textAnchor="end">
              {formatY(t)}
            </text>
          ))}
          {xTicks.map((t) => (
            <text key={t} x={x(t)} y={H - 22} textAnchor="middle">
              {formatX(t)}
            </text>
          ))}
          <text x={m.l + iw / 2} y={H - 4} textAnchor="middle" className="label">
            {xLabel}
          </text>
          <text x={m.l} y={12} className="label">
            {yLabel}
          </text>
        </g>
        {points.map((p) => (
          <g key={p.label}>
            <circle cx={x(p.x)} cy={y(p.y)} r={6} fill="var(--series-1)" stroke="#fff" strokeWidth={2} />
            <text x={x(p.x) + 9} y={y(p.y) - 8} className="label">
              {p.label}
            </text>
            <circle
              cx={x(p.x)}
              cy={y(p.y)}
              r={14}
              fill="transparent"
              onMouseEnter={(e) => {
                const svg = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setTip({ x: (x(p.x) / W) * svg.width, y: (y(p.y) / H) * svg.height, title: p.label, lines: [`${yLabel}: ${formatY(p.y)}`, `${xLabel}: ${formatX(p.x)}`, ...(p.note ? [p.note] : [])] });
              }}
            />
          </g>
        ))}
      </svg>
      <Tooltip tip={tip} />
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }): ReactNode {
  return (
    <div className="legend" style={{ marginBottom: 6 }}>
      {items.map((i) => (
        <span key={i.label}>
          <span className="swatch" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}
