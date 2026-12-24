import Link from "next/link";
import { signInAction } from "@/actions/auth";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field } from "@/components/ui";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main className="mx-auto max-w-[440px] px-6 py-14">
      <Card className="p-8">
        <h1 className="text-[28px] font-semibold">Sign in</h1>
        <p className="mt-1 mb-6 text-[15px] text-muted">
          New here?{" "}
          <Link href={`/signup${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-brand">
            Create an account
          </Link>
        </p>
        <ActionForm action={signInAction} className="flex flex-col gap-4">
          <input type="hidden" name="next" value={next ?? ""} />
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <Field label="Password" name="password" type="password" autoComplete="current-password" required />
          <SubmitButton size="lg" pendingText="Signing in…">
            Sign in
          </SubmitButton>
          <Link href="/forgot-password" className="text-center text-sm font-semibold text-brand">
            Forgot your password?
          </Link>
        </ActionForm>
      </Card>
    </main>
  );
}
