import { useState } from 'react';

export interface ChartPoint {
  label: string;
  value: number;
  /** The moving average at this game, null before there are enough games. */
  average: number | null;
}

const W = 480;
const H = 190;
const LEFT = 34;
const RIGHT = 12;
const TOP = 12;
const BOTTOM = 24;

/** About four round tick values that cover lo..hi. */
function ticks(lo: number, hi: number): number[] {
  const raw = Math.max(hi - lo, 1) / 4;
  const step = [1, 2, 5, 10, 20, 25, 50].find((s) => s >= raw) ?? 100;
  const out: number[] = [];
  for (let t = Math.floor(lo / step) * step; t < hi + step; t += step) out.push(t);
  return out;
}

/**
 * One dot per game and a line for the moving average. The dots show how much single games
 * jump around; the line is what to follow. Drawn with plain SVG, no library.
 */
export function TrendChart({
  title,
  points,
  unit = '',
  rolling,
}: {
  title: string;
  points: ChartPoint[];
  unit?: string;
  rolling: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const values = points.map((p) => p.value);
  const marks = ticks(Math.min(...values), Math.max(...values));
  const lo = marks[0]!;
  const hi = marks.at(-1)!;
  const x = (i: number) => LEFT + (i * (W - LEFT - RIGHT)) / Math.max(1, points.length - 1);
  const y = (v: number) => H - BOTTOM - ((v - lo) / (hi - lo)) * (H - TOP - BOTTOM);
  const line = points
    .map((p, i) => ({ i, average: p.average }))
    .filter((p): p is { i: number; average: number } => p.average !== null);
  const path = line.map((p, k) => `${k ? 'L' : 'M'}${x(p.i)},${y(p.average)}`).join(' ');
  const end = line.at(-1);
  const shown = active === null ? null : points[active];

  return (
    <figure className="chart trend-chart">
      <figcaption>{title}</figcaption>
      <div className="chart-box">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`${title}. The numbers are in the table below.`}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const at = ((e.clientX - box.left) / box.width) * W;
            const i = Math.round(((at - LEFT) / (W - LEFT - RIGHT)) * (points.length - 1));
            setActive(Math.min(points.length - 1, Math.max(0, i)));
          }}
          onPointerLeave={() => setActive(null)}
        >
          {marks.map((t) => (
            <g key={t}>
              <line x1={LEFT} x2={W - RIGHT} y1={y(t)} y2={y(t)} className="chart-axis" />
              <text x={LEFT - 6} y={y(t) + 3} textAnchor="end" className="chart-label">
                {t}
                {unit}
              </text>
            </g>
          ))}
          {active !== null && (
            <line x1={x(active)} x2={x(active)} y1={TOP} y2={H - BOTTOM} className="chart-cursor" />
          )}
          {points.map((p, i) => (
            <circle
              key={i}
              cx={x(i)}
              cy={y(p.value)}
              r={i === active ? 4.5 : 3}
              className={i === active ? 'trend-dot active' : 'trend-dot'}
            />
          ))}
          <path d={path} className="trend-line" />
          {end && <circle cx={x(end.i)} cy={y(end.average)} r="4.5" className="trend-end" />}
          <text x={LEFT} y={H - 6} className="chart-label">
            {points[0]?.label}
          </text>
          <text x={W - RIGHT} y={H - 6} textAnchor="end" className="chart-label">
            {points.at(-1)?.label}
          </text>
        </svg>
        {shown && (
          <div
            className="chart-tip"
            style={{
              left: `${(x(active!) / W) * 100}%`,
              transform: `translateX(${active! > points.length / 2 ? '-105%' : '5%'})`,
            }}
          >
            <strong>
              {shown.value}
              {unit}
            </strong>{' '}
            {shown.label}
            {shown.average !== null && (
              <span className="muted">
                <br />
                Average {shown.average}
                {unit}
              </span>
            )}
          </div>
        )}
      </div>
      <p className="muted small chart-key">
        <span className="key-dot" /> one game <span className="key-line" /> average of the last{' '}
        {rolling}
      </p>
      <details className="chart-table">
        <summary className="small">Show the numbers</summary>
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Game</th>
                <th scope="col">Value</th>
                <th scope="col">Average</th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p, i) => (
                <tr key={i}>
                  <th scope="row">{p.label}</th>
                  <td>
                    {p.value}
                    {unit}
                  </td>
                  <td>{p.average === null ? 'n/a' : `${p.average}${unit}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
