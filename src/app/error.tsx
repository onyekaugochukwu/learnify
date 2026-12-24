"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto flex max-w-[520px] flex-col items-center gap-3 px-6 py-24 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="text-muted">Please try again. If it keeps happening, contact the school or platform team.</p>
      <button onClick={reset} className="mt-3 rounded-lg bg-ink px-4 py-2.5 text-sm font-semibold text-white">Try again</button>
    </main>
  );
}
