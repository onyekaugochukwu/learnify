"use client";

import { useMemo, useState } from "react";
import { DEFAULT_NUDGE_BODY, DEFAULT_NUDGE_SUBJECT, NUDGE_PLACEHOLDERS, fillTemplate, unknownPlaceholders, type NudgeVars } from "@/lib/nudge-template";
import { btn, inputCls } from "../ui";

export type Recipient = { key: string; name: string; email: string; course: string; note: string | null; selectable: boolean; preselected: boolean; vars: NudgeVars };

/** Pick learners, edit the message, see exactly what the first one will get, then send. */
export function NudgeComposer({ recipients, subject: initialSubject, body: initialBody, canSaveDefault }: { recipients: Recipient[]; subject: string; body: string; canSaveDefault: boolean }) {
  const [chosen, setChosen] = useState(() => new Set(recipients.filter((r) => r.selectable && r.preselected).map((r) => r.key)));
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const first = recipients.find((r) => chosen.has(r.key)) ?? recipients[0];
  const unknown = useMemo(() => unknownPlaceholders(`${subject}\n${body}`), [subject, body]);
  const toggle = (key: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col gap-4">
        <fieldset className="rounded-[14px] border border-line bg-white p-4">
          <legend className="px-1 text-sm font-semibold">Learners ({chosen.size} of {recipients.length} chosen)</legend>
          <ul className="flex max-h-[340px] flex-col gap-1 overflow-y-auto">
            {recipients.map((r) => (
              <li key={r.key}>
                <label className={`flex items-start gap-3 rounded-lg px-2 py-2 text-sm ${r.selectable ? "cursor-pointer hover:bg-paper" : "opacity-60"}`}>
                  <input type="checkbox" name="to" value={r.key} checked={chosen.has(r.key)} disabled={!r.selectable} onChange={() => toggle(r.key)} className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
                  <span className="min-w-0">
                    <span className="font-semibold">{r.name}</span> <span className="text-muted">· {r.course}</span>
                    <span className="block text-xs text-muted">{r.email}{r.note ? ` · ${r.note}` : ""}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Subject
          <input name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className={inputCls} required />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Message
          <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={11} maxLength={5000} className={`${inputCls} font-normal`} required />
        </label>
        <details className="text-[13px] text-muted">
          <summary className="cursor-pointer">Placeholders you can use</summary>
          <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
            {Object.entries(NUDGE_PLACEHOLDERS).map(([k, v]) => (
              <li key={k}><code className="rounded bg-paper px-1">{`{${k}}`}</code> {v}</li>
            ))}
          </ul>
        </details>
        {unknown.length > 0 && <p className="text-[13px] text-danger" role="alert">Not a placeholder, so it will be sent as typed: {unknown.map((u) => `{${u}}`).join(", ")}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={btn("primary")} disabled={!chosen.size} data-testid="nudge-send">
            Send to {chosen.size} {chosen.size === 1 ? "learner" : "learners"}
          </button>
          <button type="button" className={btn("ghost", "sm")} onClick={() => { setSubject(DEFAULT_NUDGE_SUBJECT); setBody(DEFAULT_NUDGE_BODY); }}>Use Learnify’s wording</button>
          {canSaveDefault && (
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" name="saveDefault" value="1" className="h-4 w-4 accent-[var(--accent)]" /> Save this wording for next time
            </label>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Preview{first ? ` for ${first.name}` : ""}</p>
        {first && (
          <div className="rounded-[14px] border border-line bg-white p-5 text-[15px]" data-testid="nudge-preview">
            <p className="mb-3 border-b border-line-soft pb-3 font-semibold">{fillTemplate(subject, first.vars)}</p>
            {fillTemplate(body, first.vars)
              .split(/\n{2,}/)
              .map((para, i) => (
                <p key={i} className="mb-3 whitespace-pre-line">{para}</p>
              ))}
            <span className={btn("primary", "sm")}>Continue learning</span>
            <p className="mt-4 text-xs text-muted">Replies come to you. The email has a link to stop reminders like this.</p>
          </div>
        )}
      </div>
    </div>
  );
}
