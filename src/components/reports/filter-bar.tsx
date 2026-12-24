"use client";

import { useRef, useState } from "react";
import { btn, inputCls } from "../ui";

type Option = { id: string; label: string };

/** Report filters in one row. Choosing a value applies it straight away; custom dates use Apply. */
export function FilterBar({
  ranges,
  range,
  from,
  to,
  courses,
  course,
  batches,
  batch,
  extra = {},
}: {
  ranges: Record<string, string>;
  range: string;
  from: string;
  to: string;
  courses: Option[];
  course: string;
  batches: Option[];
  batch: string;
  /** Hidden fields to keep, such as the page's tab. */
  extra?: Record<string, string>;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [custom, setCustom] = useState(range === "custom");
  const submit = () => form.current?.requestSubmit();
  const sel = `${inputCls} !w-auto !py-1.5 text-sm`;
  return (
    <form ref={form} method="get" className="no-print flex flex-wrap items-end gap-3 rounded-[14px] border border-line bg-white p-3" aria-label="Report filters">
      {Object.entries(extra).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
        Period
        <select
          name="range"
          defaultValue={range}
          className={sel}
          data-testid="report-range"
          onChange={(e) => {
            const c = e.target.value === "custom";
            setCustom(c);
            if (!c) submit();
          }}
        >
          {Object.entries(ranges).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </label>
      {custom && (
        <>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
            From
            <input type="date" name="from" defaultValue={from} className={sel} required />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
            To
            <input type="date" name="to" defaultValue={to} className={sel} required />
          </label>
          <button className={btn("primary", "sm")} type="submit">Apply</button>
        </>
      )}
      {courses.length > 1 && (
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Course
          <select name="course" defaultValue={course} className={sel} onChange={submit} data-testid="report-course">
            <option value="">All courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </label>
      )}
      {batches.length > 0 && (
        <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
          Code batch
          <select name="batch" defaultValue={batch} className={sel} onChange={submit}>
            <option value="">All batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>{b.label}</option>
            ))}
          </select>
        </label>
      )}
    </form>
  );
}
