/** Code-along settings, shared by the app and the realtime service. Read when used. */
export type PairLang = "python" | "r" | "sql";
export type SqlEngine = "sqlite" | "duckdb" | "postgres";
export const LANGS: PairLang[] = ["python", "r", "sql"];
export const ENGINES: SqlEngine[] = ["sqlite", "duckdb", "postgres"];
export const LANG_NAME: Record<PairLang, string> = { python: "Python", r: "R", sql: "SQL" };

const RUNNER_DEFAULTS: Record<PairLang, [string, string]> = {
  python: ["PAIR_PYTHON_URL", "https://onyekaugochukwu.github.io/pycode/"],
  r: ["PAIR_R_URL", "https://onyekaugochukwu.github.io/arr/"],
  sql: ["PAIR_SQL_URL", "https://onyekaugochukwu.github.io/dbify/"],
};

/** A runner's address, or "" to turn that language off. Only http(s) addresses count. */
export function runnerUrl(value: string | undefined, fallback: string): string {
  const v = (value ?? fallback).trim();
  if (!v) return "";
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : "";
  } catch {
    return "";
  }
}

/** Read when used, so settings come from the environment at that moment. */
export function pairConfig() {
  const runners: Partial<Record<PairLang, string>> = {};
  for (const lang of LANGS) {
    const [key, fallback] = RUNNER_DEFAULTS[lang];
    const url = runnerUrl(process.env[key], fallback);
    if (url) runners[lang] = url;
  }
  return { runners, maxPeople: Math.min(100, Math.max(2, Math.floor(Number(process.env.PAIR_MAX_PEOPLE)) || 30)) };
}

export const pairEnabled = () => process.env.CODE_ALONGS_ENABLED !== "false" && Object.keys(pairConfig().runners).length > 0;

