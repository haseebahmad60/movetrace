import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { go, hrefFor } from '../nav';

/** One game on a chart. */
export interface ChartPoint {
  /** The game, to open its review. */
  id: string;
  playedAt: number;
  value: number;
  /** The line at this game. Null before there are enough games for an average. */
  line: number | null;
  /** More about the game, like "Won against Bob". */
  note?: string;
}

/** The gray area around a start value: `size` says how far it reaches at each game. */
export interface ChartBand {
  around: number;
  size: readonly number[];
  label: string;
}

interface Props {
  title: string;
  /** What the chart comes down to, shown between its title and the plot. */
  now?: ReactNode;
  points: readonly ChartPoint[];
  unit?: string;
  height?: number;
  /** What the line is, for the key under the chart. */
  lineLabel: string;
  /** Draw a dot for each game, when the line is an average. */
  dots?: boolean;
  band?: ChartBand;
  /** Where the last games start that the numbers compare with the ones before. */
  split?: { at: number; before: string; after: string };
}

const LEFT = 40;
const RIGHT = 48;
const TOP = 20;
const BOTTOM = 24;
/** Room for one date under the chart. */
const DATE_WIDTH = 100;

const day = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** About four round values that cover lo..hi. */
function ticks(lo: number, hi: number): number[] {
  const raw = Math.max(hi - lo, 1) / 4;
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((s) => s >= raw) ?? 500;
  const out: number[] = [];
  for (let t = Math.floor(lo / step) * step; t < hi + step; t += step) out.push(t);
  return out;
}

/** Dates under the chart: as many games, evenly spread, as there is room for. */
function dates(points: readonly ChartPoint[], width: number): { i: number; text: string }[] {
  const last = points.length - 1;
  const n = Math.min(last, Math.max(1, Math.floor((width - LEFT - RIGHT) / DATE_WIDTH)));
  // Over a year the day matters less than the year.
  const long = points[last]!.playedAt - points[0]!.playedAt > 300 * 86_400_000;
  const format: Intl.DateTimeFormatOptions = long
    ? { month: 'short', year: 'numeric' }
    : { day: 'numeric', month: 'short' };
  const out: { i: number; text: string }[] = [];
  for (let k = 0; k <= n; k++) {
    const i = Math.round((k * last) / n);
    const text = new Date(points[i]!.playedAt).toLocaleDateString(undefined, format);
    if (out.at(-1)?.text !== text) out.push({ i, text });
  }
  return out;
}

/** The width of an element, so that the text in a chart has the same size on every screen. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(480);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(240, Math.round(el.clientWidth)));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return { ref, width };
}

/**
 * Games from left to right, one step each, with a line to follow. Drawn with plain SVG, no
 * library. A click opens the game; the table under the chart has the same links and numbers.
 */
export function TrendChart({
  title,
  now,
  points,
  unit = '',
  height = 200,
  lineLabel,
  dots = false,
  band,
  split,
}: Props) {
  const { ref, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const last = points.length - 1;

  const plot = useMemo(() => {
    const values = points.map((p) => p.value);
    const reach = band ? band.size.flatMap((s) => [band.around - s, band.around + s]) : [];
    const marks = ticks(
      [...values, ...reach].reduce((a, b) => Math.min(a, b)),
      [...values, ...reach].reduce((a, b) => Math.max(a, b)),
    );
    const lo = marks[0]!;
    const hi = marks.at(-1)!;
    const x = (i: number) => LEFT + (i * (width - LEFT - RIGHT)) / Math.max(1, points.length - 1);
    const y = (v: number) => height - BOTTOM - ((v - lo) / (hi - lo)) * (height - TOP - BOTTOM);
    return { marks, x, y };
  }, [points, band, width, height]);
  const { x, y } = plot;
  // A new choice of games can be shorter than the old one.
  const shown = active === null ? undefined : points[active];
  /** The game under the pointer. */
  const under = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - box.left - LEFT) / (width - LEFT - RIGHT)) * last);
    return Math.min(last, Math.max(0, i));
  };

  return (
    <figure className="chart trend-chart">
      <figcaption>{title}</figcaption>
      {now}
      <div className="chart-box" ref={ref}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${title}. The numbers are in the table below.`}
          onPointerMove={(e) => setActive(under(e))}
          onPointerLeave={() => setActive(null)}
          // A finger has no hover: the first touch shows the numbers and must not leave the page.
          onClick={(e) => {
            const mouse = (e.nativeEvent as PointerEvent).pointerType !== 'touch';
            if (mouse) go('review', { game: points[under(e)]!.id });
          }}
        >
          <Still
            points={points}
            plot={plot}
            unit={unit}
            width={width}
            height={height}
            dots={dots}
            band={band}
            split={split}
          />
          {shown && (
            <>
              <line
                x1={x(active!)}
                x2={x(active!)}
                y1={TOP}
                y2={height - BOTTOM}
                className="chart-cursor"
              />
              <circle cx={x(active!)} cy={y(shown.value)} r="4.5" className="trend-dot active" />
            </>
          )}
        </svg>
        {shown && (
          <div
            className="chart-tip"
            style={{
              left: `${(x(active!) / width) * 100}%`,
              transform: `translateX(${active! > last / 2 ? '-105%' : '5%'})`,
            }}
          >
            <strong>
              {shown.value}
              {unit}
            </strong>{' '}
            {day(shown.playedAt)}
            <span className="muted">
              {shown.note && (
                <>
                  <br />
                  {shown.note}
                </>
              )}
              {dots && shown.line !== null && (
                <>
                  <br />
                  Average {shown.line}
                  {unit}
                </>
              )}
            </span>
          </div>
        )}
      </div>
      <p className="muted small chart-key">
        {dots && (
          <span>
            <span className="key-dot" /> one game
          </span>
        )}
        <span>
          <span className="key-line" /> {lineLabel}
        </span>
        {band && (
          <span>
            <span className="key-band" /> {band.label}
          </span>
        )}
      </p>
      <Numbers points={points} unit={unit} dots={dots} />
    </figure>
  );
}

/** Everything that stays the same while the pointer moves: with 2,000 games that is a lot. */
const Still = memo(function Still({
  points,
  plot: { marks, x, y },
  unit,
  width,
  height,
  dots,
  band,
  split,
}: Pick<Props, 'points' | 'band' | 'split'> & {
  plot: { marks: number[]; x: (i: number) => number; y: (v: number) => number };
  unit: string;
  width: number;
  height: number;
  dots: boolean;
}) {
  const path = (list: readonly (readonly [number, number])[]) =>
    list.map(([a, b], k) => `${k ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join('');
  const line = points.flatMap((p, i) => (p.line === null ? [] : [[x(i), y(p.line)] as const]));
  const end = line.at(-1);
  const area = band && [
    ...band.size.map((s, i) => [x(i), y(band.around + s)] as const),
    ...band.size.map((s, i) => [x(i), y(band.around - s)] as const).reverse(),
  ];
  return (
    <>
      {area && <path d={`${path(area)}Z`} className="trend-band" />}
      {marks.map((t) => (
        <g key={t}>
          <line x1={LEFT} x2={width - RIGHT} y1={y(t)} y2={y(t)} className="chart-axis" />
          <text x={LEFT - 6} y={y(t) + 4} textAnchor="end" className="chart-label">
            {t}
            {unit}
          </text>
        </g>
      ))}
      {split && (
        <>
          <line
            x1={x(split.at - 0.5)}
            x2={x(split.at - 0.5)}
            y1={TOP - 14}
            y2={height - BOTTOM}
            className="chart-cursor"
          />
          <text x={x(split.at - 0.5) - 6} y={TOP - 6} textAnchor="end" className="chart-label">
            {split.before}
          </text>
          <text x={x(split.at - 0.5) + 6} y={TOP - 6} className="chart-label">
            {split.after}
          </text>
        </>
      )}
      {dots && (
        // One path for all dots: a line of no length with round ends is a dot.
        <path
          d={points.map((p, i) => `M${x(i).toFixed(1)},${y(p.value).toFixed(1)}h0`).join('')}
          className="trend-dots"
          strokeWidth={points.length > 200 ? 4 : 6}
        />
      )}
      <path d={path(line)} className="trend-line" />
      {end && (
        <>
          <circle cx={end[0]} cy={end[1]} r="4.5" className="trend-end" />
          {/* An average of a few games would not fit with the numbers above the chart. */}
          {!dots && (
            <text x={end[0] + 9} y={end[1] + 4} className="chart-end">
              {points.at(-1)!.line}
              {unit}
            </text>
          )}
        </>
      )}
      {dates(points, width).map(({ i, text }) => (
        <text
          key={i}
          x={x(i)}
          y={height - 6}
          textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
          className="chart-label"
        >
          {text}
        </text>
      ))}
    </>
  );
});

/** The same numbers as a table. Its rows are made when it opens. */
function Numbers({
  points,
  unit,
  dots,
}: {
  points: readonly ChartPoint[];
  unit: string;
  dots: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details className="chart-table" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="small">Show the numbers</summary>
      {open && (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Game</th>
                <th scope="col">Value</th>
                {dots && <th scope="col">Average</th>}
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    <a href={hrefFor('review', { game: p.id })}>{day(p.playedAt)}</a>
                    {p.note && <span className="muted small"> {p.note}</span>}
                  </th>
                  <td>
                    {p.value}
                    {unit}
                  </td>
                  {dots && <td>{p.line === null ? 'n/a' : `${p.line}${unit}`}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
