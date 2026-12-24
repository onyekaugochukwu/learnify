import { changePasswordAction, removeSignatureAction, updateProfileAction, uploadSignatureAction } from "@/actions/account";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { fileUrl } from "@/lib/storage";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireUser("/account");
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
