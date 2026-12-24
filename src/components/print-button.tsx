"use client";

import { btn } from "./ui";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className={btn("primary")}>
      Print
    </button>
  );
}
