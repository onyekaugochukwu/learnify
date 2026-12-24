"use client";

import { useState } from "react";
import type { Preset } from "@/lib/ai/presets";
import { ActionForm, SubmitButton, type FormState } from "./form";
import { Checkbox, inputCls } from "./ui";

type Summary = { provider: string; baseUrl: string; model: string; hasKey: boolean; extra: Record<string, unknown> } | null;

/** One provider setting (chat model, embeddings or web search) with presets, Test connection and Save. */
export function ProviderForm({
  action,
  school,
  kind,
  presets,
  summary,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  school: string;
  kind: "chat" | "embedding" | "search";
  presets: Preset[];
  summary: Summary;
}) {
  const initial = summary?.provider ?? presets[0].id;
  const [provider, setProvider] = useState(initial);
  const [baseUrl, setBaseUrl] = useState(summary?.baseUrl ?? presets.find((p) => p.id === initial)?.baseUrl ?? "");
  const [model, setModel] = useState(summary?.model ?? presets.find((p) => p.id === initial)?.model ?? "");
  const preset = presets.find((p) => p.id === provider);
  const showUrl = !["builtin", "mock", "off", "tavily", "brave"].includes(provider);
  const showModel = kind !== "search" && !["builtin", "off", "mock"].includes(provider);
  const showKey = !["builtin", "mock", "off", "searxng"].includes(provider);
  const sameProvider = summary?.provider === provider;
  const id = (f: string) => `${kind}-${f}`;

  return (
    <ActionForm action={action} className="flex flex-col gap-3.5">
      <input type="hidden" name="school" value={school} />
      <input type="hidden" name="kind" value={kind} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id("provider")} className="text-sm font-semibold">Provider</label>
        <select
          id={id("provider")}
          name="provider"
          value={provider}
          onChange={(e) => {
            const p = presets.find((x) => x.id === e.target.value)!;
            setProvider(p.id);
            if (summary?.provider === p.id) {
              setBaseUrl(summary.baseUrl);
              setModel(summary.model);
            } else {
              setBaseUrl(p.baseUrl);
              setModel(p.model);
            }
          }}
          className={inputCls}
        >
          {presets.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
        {preset?.hint && <span className="text-[13px] text-muted">{preset.hint}</span>}
      </div>
      {showUrl && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id("url")} className="text-sm font-semibold">Base URL</label>
          <input id={id("url")} name="baseUrl" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…/v1" className={inputCls} />
        </div>
      )}
      {!showUrl && <input type="hidden" name="baseUrl" value={baseUrl} />}
      {showModel ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id("model")} className="text-sm font-semibold">Model</label>
          <input id={id("model")} name="model" value={model} onChange={(e) => setModel(e.target.value)} className={inputCls} />
        </div>
      ) : (
        <input type="hidden" name="model" value={model} />
      )}
      {showKey && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id("key")} className="text-sm font-semibold">API key</label>
          <input
            id={id("key")}
            name="apiKey"
            type="password"
            autoComplete="off"
            placeholder={sameProvider && summary?.hasKey ? "A key is saved. Leave empty to keep it." : "Paste the key"}
            className={inputCls}
          />
          {sameProvider && summary?.hasKey && <Checkbox name="clearKey" label="Remove the saved key" />}
          <span className="text-[13px] text-muted">Stored encrypted. Nobody can read it back, including admins.</span>
        </div>
      )}
      {kind === "search" && provider !== "off" && (
        <div className="grid grid-cols-[1fr_120px] gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id("allow")} className="text-sm font-semibold">Only these websites</label>
            <input
              id={id("allow")}
              name="allowlist"
              defaultValue={Array.isArray(summary?.extra.allowlist) ? (summary!.extra.allowlist as string[]).join(", ") : ""}
              placeholder="e.g. khanacademy.org, docs.python.org"
              className={inputCls}
            />
            <span className="text-[13px] text-muted">Leave empty to allow any site.</span>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id("topk")} className="text-sm font-semibold">Results</label>
            <input id={id("topk")} name="topK" type="number" min={1} max={10} defaultValue={Number(summary?.extra.topK ?? 5)} className={inputCls} />
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {provider !== "off" && (
          <SubmitButton variant="outline" name="intent" value="test" pendingText="Testing…">Test connection</SubmitButton>
        )}
        <SubmitButton name="intent" value="save" pendingText="Saving…">Save</SubmitButton>
      </div>
    </ActionForm>
  );
}
