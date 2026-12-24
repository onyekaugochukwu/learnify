"use client";

import { useState } from "react";
import { btn } from "../ui";

export function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={btn("outline", "sm")}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // Clipboard can be blocked; the code is on the page to select.
        }
      }}
    >
      {copied ? "Copied" : "Copy code"}
    </button>
  );
}
