// WordPiece tokenizer (BERT uncased) for the built-in embedding model, read from its tokenizer.json.
// Ported unchanged in behaviour from Accord's ai/local-embed.ts. No server-only import so it can be unit tested.

const MAX_TOKENS = 512;

export interface Tok {
  vocab: Map<string, number>;
  unk: number;
  cls: number;
  sep: number;
  prefix: string;
  maxChars: number;
  special: Map<string, number>;
}

const isPunct = (cp: number) =>
  (cp >= 33 && cp <= 47) || (cp >= 58 && cp <= 64) || (cp >= 91 && cp <= 96) || (cp >= 123 && cp <= 126) || /\p{P}/u.test(String.fromCodePoint(cp));
const isCjk = (cp: number) =>
  (cp >= 0x4e00 && cp <= 0x9fff) ||
  (cp >= 0x3400 && cp <= 0x4dbf) ||
  (cp >= 0x20000 && cp <= 0x2a6df) ||
  (cp >= 0x2a700 && cp <= 0x2b73f) ||
  (cp >= 0x2b740 && cp <= 0x2b81f) ||
  (cp >= 0x2b820 && cp <= 0x2ceaf) ||
  (cp >= 0xf900 && cp <= 0xfaff) ||
  (cp >= 0x2f800 && cp <= 0x2fa1f);

/** BertNormalizer (clean text, CJK spacing, lowercase, strip accents) then BertPreTokenizer (whitespace and punctuation). */
export function basicTokens(text: string): string[] {
  let s = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0 || cp === 0xfffd || (/\p{C}/u.test(ch) && ch !== "\t" && ch !== "\n" && ch !== "\r")) continue;
    if (/\s/u.test(ch)) s += " ";
    else if (isCjk(cp)) s += ` ${ch} `;
    else s += ch;
  }
  s = s.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");
  const out: string[] = [];
  for (const word of s.split(" ")) {
    if (!word) continue;
    let cur = "";
    for (const ch of word) {
      if (isPunct(ch.codePointAt(0)!)) {
        if (cur) out.push(cur);
        out.push(ch);
        cur = "";
      } else cur += ch;
    }
    if (cur) out.push(cur);
  }
  return out;
}

function wordPiece(tok: Tok, word: string): number[] {
  const chars = [...word];
  if (chars.length > tok.maxChars) return [tok.unk];
  const ids: number[] = [];
  let start = 0;
  while (start < chars.length) {
    let end = chars.length;
    let found = -1;
    while (start < end) {
      const piece = (start > 0 ? tok.prefix : "") + chars.slice(start, end).join("");
      const id = tok.vocab.get(piece);
      if (id !== undefined) {
        found = id;
        break;
      }
      end--;
    }
    if (found < 0) return [tok.unk];
    ids.push(found);
    start = end;
  }
  return ids;
}

export function encode(tok: Tok, text: string): number[] {
  const ids: number[] = [];
  const parts = tok.special.size
    ? text.split(new RegExp(`(${[...tok.special.keys()].map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`))
    : [text];
  for (const part of parts) {
    const sp = tok.special.get(part);
    if (sp !== undefined) ids.push(sp);
    else for (const w of basicTokens(part)) ids.push(...wordPiece(tok, w));
    if (ids.length >= MAX_TOKENS - 2) break;
  }
  return [tok.cls, ...ids.slice(0, MAX_TOKENS - 2), tok.sep];
}

export function loadTokenizer(json: string): Tok {
  const parsed = JSON.parse(json) as {
    model: { vocab: Record<string, number>; unk_token?: string; continuing_subword_prefix?: string; max_input_chars_per_word?: number };
    added_tokens?: { id: number; content: string; special?: boolean }[];
  };
  const vocab = new Map(Object.entries(parsed.model.vocab));
  const id = (t: string) => {
    const v = vocab.get(t);
    if (v === undefined) throw new Error(`tokenizer has no ${t}`);
    return v;
  };
  return {
    vocab,
    unk: id(parsed.model.unk_token || "[UNK]"),
    cls: id("[CLS]"),
    sep: id("[SEP]"),
    prefix: parsed.model.continuing_subword_prefix ?? "##",
    maxChars: parsed.model.max_input_chars_per_word ?? 100,
    special: new Map((parsed.added_tokens ?? []).filter((t) => t.special).map((t) => [t.content, t.id])),
  };
}
