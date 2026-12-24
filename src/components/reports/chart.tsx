"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/** Categorical slots from the validated reference palette (blue, orange): fixed order, never cycled. */
export const SERIES = ["#257de0", "#f47230"] as const;
const INK = "#191919";
const MUTED = "#666666";
const GRID = "#ECEAE4";

export type ChartSeries = { key: string; label: string };
type Row = Record<string, string | number | null>;

function TooltipBox({ active, payload, label, series, unit }: { active?: boolean; payload?: { dataKey?: unknown; value?: unknown }[]; label?: unknown; series: ChartSeries[]; unit?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-[13px] shadow-lg">
      <p className="mb-1 font-semibold" style={{ color: INK }}>{String(label)}</p>
      {series.map((s, i) => {
        const v = payload.find((p) => p.dataKey === s.key)?.value;
        if (v === null || v === undefined) return null;
        return (
          <p key={s.key} className="flex items-center gap-2" style={{ color: INK }}>
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[i] }} aria-hidden="true" />
            {s.label}: <strong>{Number(v ?? 0).toLocaleString("en-GB")}{unit ?? ""}</strong>
          </p>
        );
      })}
    </div>
  );
}

/**
 * A small report chart: bars (stacked when there are two series) or a line, one y-axis,
 * a hover tooltip, and the same numbers as a table under "Show as table".
 */
export function ReportChart({
  title,
  description,
  data,
  series,
  kind = "bar",
  unit,
  testId,
}: {
  title: string;
  description?: string;
  /** Each row has `label` (the period) and one number per series key. */
  data: Row[];
  series: ChartSeries[];
  kind?: "bar" | "line";
  unit?: string;
  testId?: string;
}) {
  const total = data.reduce((sum, r) => sum + series.reduce((s, x) => s + Number(r[x.key] ?? 0), 0), 0);
  const many = data.length > 16;
  const axis = { stroke: MUTED, fontSize: 12, tickLine: false, axisLine: false } as const;
  const tooltip = <Tooltip cursor={kind === "bar" ? { fill: "#F3F1EC" } : { stroke: "#B9B6AE", strokeWidth: 1 }} content={(p) => <TooltipBox {...(p as object)} series={series} unit={unit} />} />;
  return (
    <figure className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-line bg-white p-5" data-testid={testId}>
      <figcaption>
        <h3 className="font-display text-[16px] font-semibold">{title}</h3>
        {description && <p className="text-[13px] text-muted">{description}</p>}
      </figcaption>
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-4 text-[13px]" aria-label="Legend">
          {series.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[i] }} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div className="h-[220px]" role="img" aria-label={`${title}. ${total ? "Details in the table below." : "Nothing in this period."}`}>
        {total === 0 ? (
          <p className="flex h-full items-center justify-center rounded-lg bg-paper text-sm text-muted">Nothing in this period yet.</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {kind === "line" ? (
              <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={24} />
                <YAxis {...axis} allowDecimals={false} width={44} />
                {tooltip}
                {series.map((s, i) => (
                  <Line key={s.key} type="linear" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} dot={many ? false : { r: 4, strokeWidth: 2, stroke: "#fff", fill: SERIES[i] }} activeDot={{ r: 5, strokeWidth: 2, stroke: "#fff", fill: SERIES[i] }} isAnimationActive={false} />
                ))}
              </LineChart>
            ) : (
              <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }} barCategoryGap={many ? "18%" : "30%"}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" {...axis} interval="preserveStartEnd" minTickGap={24} />
                <YAxis {...axis} allowDecimals={unit === " h"} width={44} />
                {tooltip}
                {series.map((s, i) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.label}
                    stackId="a"
                    fill={SERIES[i]}
                    maxBarSize={28}
                    // Rounded data-end on the top segment only; a thin surface gap between stacked segments.
                    radius={i === series.length - 1 ? [4, 4, 0, 0] : 0}
                    stroke="#fff"
                    strokeWidth={series.length > 1 ? 1 : 0}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            )}
          </ResponsiveContainer>
        )}
      </div>
      <details className="text-[13px]">
        <summary className="cursor-pointer text-muted hover:text-ink">Show as table</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-line-soft">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 bg-paper">
              <tr>
                <th scope="col" className="px-3 py-1.5 text-left font-semibold">Period</th>
                {series.map((s) => (
                  <th key={s.key} scope="col" className="px-3 py-1.5 text-right font-semibold">{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={String(r.label)} className="border-t border-line-soft">
                  <th scope="row" className="px-3 py-1 text-left font-normal">{r.label}</th>
                  {series.map((s) => (
                    <td key={s.key} className="px-3 py-1 text-right tabular-nums">{r[s.key] === null ? "—" : `${Number(r[s.key] ?? 0).toLocaleString("en-GB")}${unit ?? ""}`}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
