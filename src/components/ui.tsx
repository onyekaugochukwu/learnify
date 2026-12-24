import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type Variant = "primary" | "dark" | "outline" | "ghost" | "danger" | "soft";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-[var(--accent)] text-white hover:brightness-110",
  dark: "bg-ink text-white hover:bg-black",
  outline: "border border-[#D4D1C7] bg-white text-ink hover:bg-paper",
  ghost: "text-ink hover:bg-line-soft",
  danger: "border border-[#D4D1C7] bg-white text-danger hover:bg-[#FBEFEA]",
  soft: "bg-line-soft text-ink hover:bg-line",
};

export function btn(variant: Variant = "primary", size: "sm" | "md" | "lg" = "md", extra = "") {
  const sizes = { sm: "px-3 py-2 text-[13px]", md: "px-4 py-2.5 text-sm", lg: "px-5 py-3.5 text-base" };
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap",
    VARIANTS[variant],
    sizes[size],
    extra,
  );
}

export function Button({ variant = "primary", size = "md", className, ...p }: ComponentProps<"button"> & { variant?: Variant; size?: "sm" | "md" | "lg" }) {
  return <button {...p} className={btn(variant, size, className)} />;
}

export function LinkButton({ variant = "primary", size = "md", className, ...p }: ComponentProps<typeof Link> & { variant?: Variant; size?: "sm" | "md" | "lg" }) {
  return <Link {...p} className={btn(variant, size, className)} />;
}

export const inputCls =
  "w-full rounded-lg border border-[#D4D1C7] bg-white px-3.5 py-2.5 text-[15px] text-ink placeholder:text-[#8C8F97] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20";

export function Field({
  label,
  hint,
  name,
  className,
  children,
  ...input
}: { label: string; hint?: ReactNode; name: string; children?: ReactNode } & ComponentProps<"input">) {
  const id = input.id ?? `f-${name}`;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {children ?? <input id={id} name={name} className={inputCls} {...input} />}
      {hint && <span className="text-[13px] text-muted">{hint}</span>}
    </div>
  );
}

export function TextArea({ label, name, hint, className, ...p }: { label: string; name: string; hint?: ReactNode } & ComponentProps<"textarea">) {
  const id = p.id ?? `f-${name}`;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <textarea id={id} name={name} rows={4} className={inputCls} {...p} />
      {hint && <span className="text-[13px] text-muted">{hint}</span>}
    </div>
  );
}

export function Select({
  label,
  name,
  options,
  className,
  ...p
}: { label: string; name: string; options: { value: string; label: string }[] } & ComponentProps<"select">) {
  const id = p.id ?? `f-${name}`;
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <select id={id} name={name} className={inputCls} {...p}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Checkbox({ label, name, ...p }: { label: ReactNode; name: string } & ComponentProps<"input">) {
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="checkbox" name={name} className="mt-0.5 h-[18px] w-[18px] accent-[var(--accent)]" {...p} />
      <span>{label}</span>
    </label>
  );
}

export function Card({ className, ...p }: ComponentProps<"div">) {
  return <div {...p} className={cx("rounded-[14px] border border-line bg-white", className)} />;
}

type Tone = "green" | "amber" | "grey" | "red" | "blue" | "purple" | "yellow";
const TONES: Record<Tone, string> = {
  green: "bg-brand-chip text-[#0B5A4D]",
  amber: "bg-warn-soft text-warn-ink",
  grey: "bg-line-soft text-[#4A4D55]",
  red: "bg-[#F1E4E1] text-[#7A1F0E]",
  blue: "bg-[#E6EEF8] text-[#1E3A5F]",
  purple: "bg-[#F4E9FA] text-[#5B2A86]",
  yellow: "bg-[#FFF4D6] text-[#6B4A00]",
};

export function Badge({ tone = "grey", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold", TONES[tone], className)}>{children}</span>;
}

export function PageTitle({ title, subtitle, actions, crumbs }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; crumbs?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {crumbs && <p className="mb-1 text-[13px] text-muted">{crumbs}</p>}
        <h1 className="text-[28px] leading-tight font-semibold">{title}</h1>
        {subtitle && <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[14px] border border-dashed border-[#C9C6BC] bg-white/60 px-6 py-10 text-center">
      <p className="font-display text-lg font-semibold">{title}</p>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Avatar({ name, color = "#0E6B5C", size = 36 }: { name: string; color?: string; size?: number }) {
  const ini = name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
      style={{ width: size, height: size, background: color }}
    >
      {ini}
    </span>
  );
}

export function ProgressBar({ value, color = "var(--accent)" }: { value: number; color?: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-line-soft" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-2 rounded-full" style={{ width: `${Math.min(100, Math.max(0, value))}%`, background: color }} />
    </div>
  );
}

export function SchoolMark({ name, logoUrl, size = 36 }: { name: string; logoUrl?: string | null; size?: number }) {
  if (logoUrl)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" width={size} height={size} className="rounded-lg object-cover" style={{ width: size, height: size }} />;
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] font-display font-bold text-white"
      style={{ width: size, height: size }}
    >
      {name.trim()[0]?.toUpperCase()}
    </span>
  );
}

export function Alert({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const cls = {
    info: "bg-brand-soft border-[#BFDDD5] text-[#0B5A4D]",
    ok: "bg-brand-soft border-[#BFDDD5] text-[#0B5A4D]",
    warn: "bg-warn-soft border-[#F3C9A6] text-warn-ink",
    error: "bg-[#FDF0E7] border-[#F3C9A6] text-warn-ink",
  }[tone];
  return <div className={cx("rounded-xl border px-4 py-3 text-sm", cls)}>{children}</div>;
}

export const LESSON_TYPE_LABEL: Record<string, string> = {
  VIDEO: "Video",
  TEXT: "Text",
  PDF: "PDF",
  FILE: "File",
  QUIZ: "Quiz",
  ASSIGNMENT: "Assignment",
  LIVE: "Live",
};
export const LESSON_TYPE_TONE: Record<string, Tone> = {
  VIDEO: "blue",
  TEXT: "grey",
  PDF: "purple",
  FILE: "purple",
  QUIZ: "amber",
  ASSIGNMENT: "yellow",
  LIVE: "green",
};

export function srOnly() {
  return "absolute h-px w-px overflow-hidden whitespace-nowrap [clip:rect(0,0,0,0)]";
}
