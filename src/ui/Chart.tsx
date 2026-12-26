import { useId } from 'react';
import { useStore } from '../state/store';

export interface BarRow {
  label: string;
  /** The value that is drawn solid; null where nothing was recorded (a gap, not a zero). */
  value: number | null;
  /** An optional second value drawn behind it as an outline: what was planned. */
  behind?: number | null;
}

/**
 * A column chart drawn by hand: no chart library, no network. The same numbers are offered as a table
 * under the picture, for a screen reader and for anyone who wants the exact values.
 */
export function BarChart({ title, rows, format, legend }: { title: string; rows: BarRow[]; format: (value: number) => string; legend?: { value: string; behind: string } }) {
  const { t } = useStore().i18n;
  const id = useId();
  const top = Math.max(1, ...rows.flatMap((r) => [r.value ?? 0, r.behind ?? 0]));
  const width = 28;
  const gap = 10;
  const height = 120;
  const total = rows.length * (width + gap) + gap;
  const y = (v: number) => Math.max(v > 0 ? 3 : 0, (v / top) * height);
  if (rows.every((r) => r.value === null && (r.behind ?? null) === null)) return <p className="muted">{t('month.noData')}</p>;
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${total} ${height + 22}`} role="img" aria-labelledby={id} preserveAspectRatio="xMinYMax meet">
        <title id={id}>{title}</title>
        <line x1="0" x2={total} y1={height + 0.5} y2={height + 0.5} className="chart-axis" />
        {rows.map((r, i) => {
          const x = gap + i * (width + gap);
          return (
            <g key={`${r.label}-${i}`}>
              {r.behind != null && r.behind > 0 && <rect x={x} y={height - y(r.behind)} width={width} height={y(r.behind)} rx="5" className="chart-behind" />}
              {r.value != null && r.value > 0 && <rect x={x + (r.behind != null ? 5 : 0)} y={height - y(r.value)} width={width - (r.behind != null ? 10 : 0)} height={y(r.value)} rx="4" className="chart-bar" />}
              <text x={x + width / 2} y={height + 15} textAnchor="middle" className="chart-label">{r.label}</text>
            </g>
          );
        })}
      </svg>
      {legend && (
        <p className="chart-legend">
          <span className="chart-key bar" aria-hidden="true" /> {legend.value}
          <span className="chart-key behind" aria-hidden="true" /> {legend.behind}
        </p>
      )}
      <details>
        <summary>{t('an.asTable')}</summary>
        <table className="chart-table">
          <thead>
            <tr>
              <th scope="col">{t('an.period')}</th>
              <th scope="col">{legend?.value ?? title}</th>
              {legend && <th scope="col">{legend.behind}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.label}-${i}`}>
                <th scope="row">{r.label}</th>
                <td>{r.value === null ? t('month.noData') : format(r.value)}</td>
                {legend && <td>{r.behind == null ? t('month.noData') : format(r.behind)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/**
 * A line over an area, for a value that is an average and not a sum (sleep). Where nothing was recorded the line
 * breaks: a gap is not drawn as a fall to zero. The table under the picture carries the same numbers.
 */
export function LineChart({ title, rows, format }: { title: string; rows: BarRow[]; format: (value: number) => string }) {
  const { t } = useStore().i18n;
  const id = useId();
  const known = rows.flatMap((r) => (r.value === null ? [] : [r.value]));
  if (known.length === 0) return <p className="muted">{t('month.noData')}</p>;
  const step = 38;
  const height = 120;
  const total = Math.max(1, rows.length - 1) * step + 28;
  // The scale starts a little under the smallest value, so that an hour of difference is visible.
  const low = Math.max(0, Math.min(...known) - 60);
  const high = Math.max(low + 1, ...known);
  const x = (i: number) => 14 + i * step;
  const y = (v: number) => height - 6 - ((v - low) / (high - low)) * (height - 16);
  const runs: { x: number; y: number }[][] = [];
  rows.forEach((r, i) => {
    if (r.value === null) return;
    const before = i > 0 ? rows[i - 1]!.value : null;
    if (before === null || runs.length === 0) runs.push([]);
    runs.at(-1)!.push({ x: x(i), y: y(r.value) });
  });
  const path = (run: { x: number; y: number }[]) => run.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${total} ${height + 22}`} role="img" aria-labelledby={id} preserveAspectRatio="xMinYMax meet">
        <title id={id}>{title}</title>
        <line x1="0" x2={total} y1={height + 0.5} y2={height + 0.5} className="chart-axis" />
        {runs.map((run) => (
          <g key={`${run[0]!.x}`}>
            {run.length > 1 && <path d={`${path(run)} L${run.at(-1)!.x} ${height} L${run[0]!.x} ${height} Z`} className="chart-area" />}
            {run.length > 1 && <path d={path(run)} className="chart-line" />}
            {run.map((p) => <circle key={p.x} cx={p.x} cy={p.y} r="3.5" className="chart-dot" />)}
          </g>
        ))}
        {rows.map((r, i) => <text key={`${r.label}-${i}`} x={x(i)} y={height + 15} textAnchor="middle" className="chart-label">{r.label}</text>)}
      </svg>
      <details>
        <summary>{t('an.asTable')}</summary>
        <table className="chart-table">
          <thead>
            <tr>
              <th scope="col">{t('an.period')}</th>
              <th scope="col">{title}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.label}-${i}`}>
                <th scope="row">{r.label}</th>
                <td>{r.value === null ? t('month.noData') : format(r.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** A ring that fills with the share of something that has passed. The number is written inside. */
export function Ring({ percent, label }: { percent: number; label: string }) {
  const value = Math.max(0, Math.min(100, percent));
  const r = 30;
  const length = 2 * Math.PI * r;
  return (
    <figure className="ring">
      <svg viewBox="0 0 72 72" role="img" aria-label={`${label}: ${Math.round(value)}%`}>
        <circle cx="36" cy="36" r={r} className="ring-track" />
        <circle cx="36" cy="36" r={r} className="ring-fill" strokeDasharray={`${(value / 100) * length} ${length}`} transform="rotate(-90 36 36)" />
        <text x="36" y="41" textAnchor="middle" className="ring-text">{Math.round(value)}%</text>
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}
