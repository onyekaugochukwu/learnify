import Link from "next/link";
import { redirect } from "next/navigation";
import { signUpAction } from "@/actions/auth";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Checkbox, Field } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Create account" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await getCurrentUser()) redirect(next ?? "/dashboard");
  return (
    <main className="mx-auto max-w-[520px] px-6 py-14">
      <Card className="p-8">
        <h1 className="text-[28px] font-semibold">Create your account</h1>
        <p className="mt-1 mb-6 text-[15px] text-muted">
          One account works in every school on the platform. Already have one?{" "}
          <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-brand">
            Sign in
          </Link>
        </p>
        <ActionForm action={signUpAction} className="flex flex-col gap-4">
          <input type="hidden" name="next" value={next ?? ""} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name" name="firstName" autoComplete="given-name" required />
            <Field label="Last name" name="lastName" autoComplete="family-name" required />
          </div>
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
          <Field label="Access code (optional)" name="code" placeholder="LRN-XXXX-XXXX" className="font-display" hint="Got a code from a school? Enter it to unlock your course straight away." />
          <Checkbox name="terms" required label="I agree to the terms of use and privacy policy." />
          <SubmitButton size="lg" pendingText="Creating account…">
            Create account
          </SubmitButton>
        </ActionForm>
      </Card>
    </main>
  );
}
