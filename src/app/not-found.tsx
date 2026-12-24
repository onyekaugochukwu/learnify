import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-[520px] flex-col items-center gap-3 px-6 py-24 text-center">
      <p className="font-display text-5xl font-bold">404</p>
      <h1 className="text-xl font-semibold">We couldn&apos;t find that page</h1>
      <p className="text-muted">It may have moved, or the school isn&apos;t public yet.</p>
      <Link href="/" className="mt-3 font-semibold text-brand">Go to the home page</Link>
    </main>
  );
}
