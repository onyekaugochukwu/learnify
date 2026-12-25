import { changePasswordAction, removeSignatureAction, updateProfileAction, uploadSignatureAction } from "@/actions/account";
import { ActionForm, SubmitButton } from "@/components/form";
import Link from "next/link";
import { Alert, Card, Field, btn } from "@/components/ui";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { memberships, schools } from "@/db/schema";
import { setEmailPrefAction } from "@/actions/email-prefs";
import { isStaffRole } from "@/lib/tenancy";
import { requireUser } from "@/lib/auth";
import { fileUrl } from "@/lib/storage";

export const metadata = { title: "Account" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const user = await requireUser("/account");
  const { ok } = await searchParams;
  const mine = await db
    .select({ m: memberships, school: schools.name })
    .from(memberships)
    .innerJoin(schools, eq(schools.id, memberships.schoolId))
    .where(eq(memberships.userId, user.id))
    .orderBy(asc(schools.name));
  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-6 px-6 py-10">
      <h1 className="text-[30px] font-semibold">Account</h1>
      <Card className="p-6">
        <h2 className="mb-4 text-lg font-semibold">Profile</h2>
        <ActionForm action={updateProfileAction} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name" name="firstName" defaultValue={user.firstName} required />
            <Field label="Last name" name="lastName" defaultValue={user.lastName} required />
          </div>
          <Field label="Email" name="email" value={user.email} disabled hint="Contact the platform team to change your email." />
          <div><SubmitButton>Save profile</SubmitButton></div>
        </ActionForm>
      </Card>

      <Card className="p-6">
        <h2 className="text-lg font-semibold">Certificate signature</h2>
        <p className="mt-1 mb-4 text-sm text-muted">
          If you teach, your signature is printed on certificates for your courses. Sign on white paper, photograph it, and
          upload a PNG (transparent background looks best) or JPG.
        </p>
        {user.signatureKey && (
          <div className="mb-4 flex flex-wrap items-center gap-4 rounded-xl border border-line-soft bg-[#FFFDF8] p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileUrl(user.signatureKey)!} alt="Your current signature" className="h-14 max-w-[220px] object-contain" />
            <form action={removeSignatureAction}>
              <button className="text-sm font-semibold text-danger">Remove</button>
            </form>
          </div>
        )}
        <ActionForm action={uploadSignatureAction} className="flex flex-col gap-4">
          <Field label={user.signatureKey ? "Replace signature" : "Signature image"} name="signature" type="file" accept="image/png,image/jpeg" required />
          <div><SubmitButton>Upload signature</SubmitButton></div>
        </ActionForm>
      </Card>

      {mine.length > 0 && (
        <Card className="scroll-mt-20 p-6" id="emails" data-testid="email-prefs">
          <h2 className="text-lg font-semibold">Emails from your schools</h2>
          <p className="mt-1 mb-4 text-sm text-muted">Emails about your account, access codes and certificates always arrive.</p>
          {ok === "emails" && <div className="mb-3"><Alert tone="ok">Saved.</Alert></div>}
          <div className="flex flex-col divide-y divide-line-soft">
            {mine.map(({ m, school }) => (
              <form key={m.id} action={setEmailPrefAction} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
                <input type="hidden" name="m" value={m.id} />
                <span className="min-w-[160px] grow font-semibold">{school}</span>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="nudges" defaultChecked={m.emailNudges} className="h-4 w-4 accent-[var(--accent)]" /> Reminders from staff
                </label>
                {isStaffRole(m.role) && (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="digest" defaultChecked={m.emailDigest} className="h-4 w-4 accent-[var(--accent)]" /> Weekly summary
                  </label>
                )}
                {!isStaffRole(m.role) && <input type="hidden" name="digest" value={m.emailDigest ? "on" : ""} />}
                <SubmitButton variant="outline" size="sm">Save</SubmitButton>
              </form>
            ))}
          </div>
        </Card>
      )}
      <Card className="flex flex-col gap-3 p-6" data-testid="your-data">
        <h2 className="text-lg font-semibold">Your data</h2>
        <p className="text-sm text-muted">Download everything Learnify holds about you as a file: your access, progress, quiz answers, assignments, certificates, posts, AI tutor chats and activity.</p>
        <div className="flex flex-wrap gap-3">
          <a href="/api/account/export" className={btn("outline", "sm")} download>Download my data</a>
          <Link href="/account/delete" className={btn("ghost", "sm")}>Delete my account</Link>
        </div>
      </Card>
      <Card className="p-6">
        <h2 className="mb-4 text-lg font-semibold">Password</h2>
        <ActionForm action={changePasswordAction} resetOnSuccess className="flex flex-col gap-4">
          <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
          <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
          <div><SubmitButton>Change password</SubmitButton></div>
        </ActionForm>
      </Card>
    </main>
  );
}
