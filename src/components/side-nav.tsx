"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { cx } from "./ui";

/**
 * A section menu (school admin, learner area): a sidebar on wider screens. On phones it folds into a
 * top bar with a Menu button, so pages start with their content. It closes on navigation, Escape or a
 * tap outside.
 */
export function SideNav({
  brand,
  role,
  children,
  footer,
  label,
  dark = false,
  testId = "side-nav",
}: {
  brand: React.ReactNode;
  role?: string;
  children: React.ReactNode;
  footer: React.ReactNode;
  label: string;
  dark?: boolean;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const id = useId();

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  return (
    <>
      {/* Phones: top bar */}
      <div className={cx("no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b px-4 md:hidden", dark ? "border-white/10 bg-ink text-paper" : "border-line bg-white")}>
        <div className="min-w-0 truncate">{brand}</div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={id}
          className={cx("flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-semibold", dark ? "border-white/25" : "border-line")}
          data-testid={`${testId}-button`}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
          {open ? "Close" : "Menu"}
        </button>
      </div>
      {open && <div className="fixed inset-0 top-14 z-20 bg-black/25 md:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}

      <nav
        id={id}
        aria-label={label}
        data-testid={testId}
        className={cx(
          "no-print flex-col gap-1",
          dark ? "bg-ink text-paper" : "bg-white",
          // phones: a panel under the top bar, only while open
          open ? "fixed inset-x-0 top-14 z-30 flex max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-b px-3 py-3 shadow-lg" : "hidden",
          dark ? "border-white/10" : "border-line",
          // wider screens: the sidebar, always shown
          "md:static md:flex md:max-h-none md:max-w-[250px] md:min-w-[210px] md:flex-[0_0_230px] md:overflow-visible md:border-b-0 md:px-3.5 md:py-6 md:shadow-none",
          dark ? "" : "md:border-r",
        )}
      >
        <div className="hidden md:block">
          {brand}
          {role ? <p className={cx("mx-2 mt-1 mb-4 text-xs", dark ? "text-paper/60" : "text-muted")}>{role}</p> : <div className="mb-4" />}
        </div>
        {role && <p className={cx("mx-2 mb-1 text-xs md:hidden", dark ? "text-paper/60" : "text-muted")}>{role}</p>}
        {children}
        <div className={cx("mt-2 flex flex-col gap-1 border-t pt-2 md:mt-auto md:border-0 md:pt-6", dark ? "border-white/10" : "border-line-soft")}>{footer}</div>
      </nav>
    </>
  );
}
