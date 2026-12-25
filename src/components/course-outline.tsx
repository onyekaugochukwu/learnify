"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { cx } from "./ui";

/**
 * The lesson list beside a lesson. On wide screens it's a sidebar. On phones and tablets it folds into
 * a "Course contents" bar above the lesson, so the lesson comes first; any lesson is one tap away.
 */
export function CourseOutline({ position, children }: { position: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const id = useId();
  useEffect(() => setOpen(false), [path]);
  return (
    <div className="w-full border-b border-line bg-white lg:w-auto lg:max-w-[340px] lg:min-w-[260px] lg:flex-[0_0_300px] lg:border-r lg:border-b-0">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm lg:hidden"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        data-testid="outline-toggle"
      >
        <span className="min-w-0">
          <span className="block font-semibold">Course contents</span>
          <span className="block truncate text-xs text-muted">{position}</span>
        </span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className={cx("shrink-0 transition-transform", open && "rotate-180")}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      <nav id={id} aria-label="Course outline" data-testid="course-outline" className={cx("pb-3 lg:block lg:py-5", open ? "block border-t border-line-soft pt-3" : "hidden")}>
        {children}
      </nav>
    </div>
  );
}
