import Link from "next/link";
import { signOutAction } from "@/actions/auth";
import { getCurrentUser } from "@/lib/auth";
import { btn } from "./ui";

export function Wordmark() {
  return (
    <Link href="/" className="font-display text-xl font-bold tracking-tight text-ink">
      {process.env.APP_NAME?.toLowerCase() ?? "learnify"}
    </Link>
  );
}

export async function SiteHeader() {
  const user = await getCurrentUser();
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-4 px-6 py-4">
        <div className="grow">
          <Wordmark />
        </div>
        <nav className="flex flex-wrap items-center gap-2 text-sm">
          {user ? (
            <>
              {user.isSuperAdmin && (
                <Link href="/platform" className={btn("ghost", "sm")}>
                  Platform admin
                </Link>
              )}
              <Link href="/dashboard" className={btn("ghost", "sm")}>
                My schools
              </Link>
              <Link href="/account" className={btn("ghost", "sm")}>
                Account
              </Link>
              <form action={signOutAction}>
                <button className={btn("outline", "sm")}>Sign out</button>
              </form>
            </>
          ) : (
            <>
              <Link href="/login" className={btn("outline", "sm")}>
                Sign in
              </Link>
              <Link href="/signup" className={btn("dark", "sm")}>
                Create account
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
