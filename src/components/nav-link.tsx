"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

export function NavLink({
  href,
  children,
  exact = false,
  dark = false,
}: {
  href: string;
  children: React.ReactNode;
  exact?: boolean;
  dark?: boolean;
}) {
  const path = usePathname();
  const active = exact ? path === href : path === href || path.startsWith(href + "/");
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cx(
        "rounded-lg px-3 py-2.5 text-sm",
        dark
          ? active
            ? "bg-[#23262E] font-semibold text-white"
            : "text-[#C9C7C0] hover:bg-[#23262E] hover:text-white"
          : active
            ? "bg-brand-soft font-semibold text-ink"
            : "text-ink hover:bg-paper",
      )}
    >
      {children}
    </Link>
  );
}
