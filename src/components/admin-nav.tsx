"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { cx } from "./ui";

/**
 * The school admin menu: a sidebar on wider screens. On phones it folds into a top bar with a
 * Menu button, so pages start with their content. It closes on navigation, Escape or a tap outside.
 */
export function AdminNav({ brand, role, children, footer }: { brand: React.ReactNode; role: string; children: React.ReactNode; footer: React.ReactNode }) {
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
      <div className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-white px-4 md:hidden">
        <div className="min-w-0 truncate">{brand}</div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={id}
          className="flex shrink-0 items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm font-semibold"
          data-testid="admin-menu-button"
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
        aria-label="School admin"
        data-testid="admin-nav"
        className={cx(
          "no-print flex-col gap-1 bg-white",
          // phones: a panel under the top bar, only while open
          open ? "fixed inset-x-0 top-14 z-30 flex max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-b border-line px-3 py-3 shadow-lg" : "hidden",
          // wider screens: the sidebar, always shown
          "md:static md:flex md:max-h-none md:max-w-[240px] md:min-w-[200px] md:flex-[1_1_220px] md:overflow-visible md:border-r md:border-b-0 md:px-3.5 md:py-6 md:shadow-none",
        )}
      >
        <div className="hidden md:block">
          {brand}
          <p className="mx-2 mt-1 mb-4 text-xs text-muted">{role}</p>
        </div>
        <p className="mx-2 mb-1 text-xs text-muted md:hidden">{role}</p>
        {children}
        <div className="mt-2 flex flex-col gap-1 border-t border-line-soft pt-2 md:mt-auto md:border-0 md:pt-6">{footer}</div>
      </nav>
    </>
  );
}
