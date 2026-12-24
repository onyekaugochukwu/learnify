"use client";

import { useEffect, useState } from "react";
import { inputCls } from "./ui";

/** Access code field that checks the code as the student types. */
export function CodeInput({ school, defaultValue = "", required, label = "Access code" }: { school?: string; defaultValue?: string; required?: boolean; label?: string }) {
  const [value, setValue] = useState(defaultValue);
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    const raw = value.replace(/[^A-Za-z0-9]/g, "");
    if (raw.length < 11) {
      setState(null);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const qs = new URLSearchParams({ code: value, ...(school ? { school } : {}) });
        const res = await fetch(`/api/codes/check?${qs}`, { signal: ctrl.signal });
        setState(await res.json());
      } catch {
        /* ignore aborted checks */
      }
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [value, school]);

  return (
    <div className={`flex flex-col gap-1.5 rounded-xl border p-4 ${state?.ok ? "border-[#BFDDD5] bg-brand-soft" : "border-line bg-paper"}`}>
      <label htmlFor="code" className="text-sm font-semibold">{label}</label>
      <input
        id="code"
        name="code"
        value={value}
        onChange={(e) => setValue(e.target.value.toUpperCase())}
        placeholder="LRN-XXXX-XXXX"
        autoComplete="off"
        spellCheck={false}
        required={required}
        className={`${inputCls} font-display text-[17px] tracking-[0.08em]`}
      />
      <p aria-live="polite" className={`min-h-5 text-sm ${state?.ok ? "text-[#0B5A4D]" : "text-warn-ink"}`}>
        {state?.message ? (state.ok ? `✓ ${state.message}` : state.message) : ""}
      </p>
    </div>
  );
}
