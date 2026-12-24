import Link from "next/link";
import { redeemAction } from "@/actions/account";
import { signUpAction } from "@/actions/auth";
import { CodeInput } from "@/components/code-input";
import { ActionForm, SubmitButton } from "@/components/form";
import { SchoolHeader } from "@/components/school-header";
import { Card, Checkbox, Field } from "@/components/ui";
import { loadVisibleSchool, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Redeem an access code" };

export default async function RedeemPage({ params, searchParams }: { params: Promise<{ school: string }>; searchParams: Promise<{ code?: string }> }) {
  const { school: slug } = await params;
  const { code } = await searchParams;
  const { school, user, role } = await loadVisibleSchool(slug);
  const next = schoolPath(slug, `/redeem${code ? `?code=${encodeURIComponent(code)}` : ""}`);

  return (
    <>
      <SchoolHeader school={school} user={user} role={role} />
      <main className="mx-auto flex max-w-[1080px] flex-wrap items-start gap-10 px-6 py-14">
        <Card className="min-w-0 flex-[1_1_480px] p-9">
          {user ? (
            <>
              <h1 className="text-[32px] font-semibold">Redeem your code</h1>
              <p className="mt-2 mb-7 text-[15px] text-muted">Signed in as {user.email}. Your 30 days start as soon as you redeem.</p>
              <ActionForm action={redeemAction} className="flex flex-col gap-5">
                <input type="hidden" name="school" value={slug} />
                <CodeInput school={slug} defaultValue={code} required />
                <SubmitButton size="lg" pendingText="Unlocking…">Redeem and start learning</SubmitButton>
              </ActionForm>
            </>
          ) : (
            <>
              <h1 className="text-[32px] font-semibold">Create your account</h1>
              <p className="mt-2 mb-7 text-[15px] text-muted">
                Already have an account?{" "}
                <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-semibold text-[var(--accent)]">Sign in</Link> and redeem from there.
              </p>
              <ActionForm action={signUpAction} className="flex flex-col gap-[18px]">
                <input type="hidden" name="school" value={slug} />
                <div className="grid grid-cols-2 gap-3.5">
                  <Field label="First name" name="firstName" autoComplete="given-name" required />
                  <Field label="Last name" name="lastName" autoComplete="family-name" required />
                </div>
                <Field label="Email" name="email" type="email" autoComplete="email" required />
                <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
                <CodeInput school={slug} defaultValue={code} required />
                <Checkbox name="terms" required label={`I agree to ${school.name}'s terms and the platform's privacy policy.`} />
                <SubmitButton size="lg" pendingText="Creating account…">Create account and start 30 days</SubmitButton>
                <p className="text-center text-[13px] text-muted">We&apos;ll email you a link to confirm your address.</p>
              </ActionForm>
            </>
          )}
        </Card>
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-5">
          <div className="rounded-2xl bg-ink p-7 text-paper">
            <p className="mb-2 text-[13px] font-semibold tracking-[0.08em] text-mint uppercase">How it works</p>
            <ul className="flex flex-col gap-3 text-[15px]">
              <li className="flex justify-between gap-3 border-b border-[#2D3038] pb-3"><span className="text-[#C9C7C0]">Access</span><span className="font-semibold">30 days</span></li>
              <li className="flex justify-between gap-3 border-b border-[#2D3038] pb-3"><span className="text-[#C9C7C0]">Starts</span><span className="font-semibold">When you redeem</span></li>
              <li className="flex justify-between gap-3 border-b border-[#2D3038] pb-3"><span className="text-[#C9C7C0]">Redeem again early</span><span className="font-semibold text-right">Days are added on</span></li>
              <li className="flex justify-between gap-3"><span className="text-[#C9C7C0]">If access lapses</span><span className="font-semibold">Progress is kept</span></li>
            </ul>
          </div>
          <Card className="p-6 text-sm text-muted">
            No code yet? Contact {school.name} to arrange access{school.contactInfo ? ":" : "."}
            {school.contactInfo && <p className="mt-2 whitespace-pre-line text-ink">{school.contactInfo}</p>}
          </Card>
        </aside>
      </main>
    </>
  );
}
