/** Next.js hook: report server errors to the operator (see ALERT_EMAIL / ALERT_WEBHOOK_URL). */
export async function onRequestError(error: unknown, request: { path: string; method: string }, context: { routerKind: string; routePath: string; routeType: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const err = error as Error & { digest?: string };
  // Redirects and not-found are normal control flow in Next.js, not errors.
  if (err?.digest && /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK)/.test(err.digest)) return;
  const { alert } = await import("./lib/alerts");
  const where = `${request.method} ${context.routePath || request.path.split("?")[0]}`;
  await alert({
    source: "app",
    title: `${err?.name ?? "Error"} in ${where}`,
    detail: `${err?.message ?? String(error)}${err?.digest ? `\nError ID: ${err.digest} (search the app log for it)` : ""}\n${(err?.stack ?? "").split("\n").slice(1, 6).join("\n")}`,
  }).catch(() => undefined);
}
