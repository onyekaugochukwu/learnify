/** Showing code-along output safely (ported from Accord's PairPal). */

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
export const stripAnsi = (s: string) => s.replace(ANSI, "");

const ALLOWED_TAGS = new Set(["TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "TD", "CAPTION", "SMALL", "BR", "B", "STRONG", "I", "EM", "CODE", "PRE", "P", "DIV", "SPAN", "UL", "OL", "LI", "SUB", "SUP"]);
const DROPPED = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "TEMPLATE", "NOSCRIPT", "SVG", "MATH"]);

/**
 * Output HTML (data frames from arr and pycode) comes from code someone typed, through another site:
 * keep only plain table and text markup, with no attributes but a few safe classes. Browser only.
 */
export function safeHtml(html: string): string {
  const parsed = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const clean = (node: Element): Node => {
    const out = document.createElement(ALLOWED_TAGS.has(node.tagName) ? node.tagName.toLowerCase() : "span");
    const cls = node.getAttribute("class");
    if (cls && /^(dataframe|na|index)( |$)/.test(cls)) out.className = cls.split(" ")[0]!;
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) out.appendChild(document.createTextNode(child.textContent ?? ""));
      else if (child.nodeType === Node.ELEMENT_NODE && !DROPPED.has((child as Element).tagName.toUpperCase())) out.appendChild(clean(child as Element));
    }
    return out;
  };
  const root = parsed.body.firstElementChild;
  if (!root) return "";
  const wrapper = document.createElement("div");
  wrapper.appendChild(clean(root));
  return wrapper.innerHTML;
}

/** Hint text from the runners: `code` and **bold** only. */
export function hintParts(text: string): { kind: "text" | "code" | "bold"; text: string }[] {
  return text
    .split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("`") && part.endsWith("`") && part.length > 2
        ? { kind: "code" as const, text: part.slice(1, -1) }
        : part.startsWith("**") && part.endsWith("**") && part.length > 4
          ? { kind: "bold" as const, text: part.slice(2, -2) }
          : { kind: "text" as const, text: part },
    );
}

/** Only plain base64 goes into a data: URL for a plot. */
export const isBase64 = (v: unknown): v is string => typeof v === "string" && v.length < 4_000_000 && /^[A-Za-z0-9+/=\s]+$/.test(v);
