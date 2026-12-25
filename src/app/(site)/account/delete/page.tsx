import Link from "next/link";
import { deleteAccountAction } from "@/actions/account";
import { ActionForm, SubmitButton } from "@/components/form";
import { Alert, Card, Field } from "@/components/ui";
import { deletionBlockers } from "@/lib/account-data";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Delete your account" };

export default async function DeleteAccountPage() {
  const user = await requireUser("/account/delete");
  const blockers = await deletionBlockers(user.id);
  return (
    <main className="mx-auto flex max-w-[640px] flex-col gap-5 px-4 py-10 sm:px-6">
      <p className="text-sm"><Link href="/account" className="font-semibold text-[var(--accent)]">← Account</Link></p>
      <h1 className="text-[30px] font-semibold">Delete your account</h1>
      <Card className="flex flex-col gap-3 p-6 text-[15px]">
        <p className="font-semibold">This can’t be undone. It permanently removes:</p>
        <ul className="ml-5 list-disc space-y-1">
          <li>your account ({user.email}) and your access at every school;</li>
          <li>your progress, quiz results, assignments and the files you uploaded;</li>
          <li>your certificates: their verification links will stop working;</li>
          <li>your discussion posts (replies from others stay) and your AI tutor chats.</li>
        </ul>
        <p>
          You may want to <a href="/api/account/export" className="font-semibold text-[var(--accent)] underline-offset-2 hover:underline">download your data</a> and save your certificate PDFs first. Days left on a code are lost too.
        </p>
      </Card>
      {blockers.length ? (
        <Alert tone="warn">
          <span className="block font-semibold">You can’t delete your account yet:</span>
          {blockers.map((b) => (
            <span key={b} className="mt-1 block">{b}</span>
          ))}
        </Alert>
      ) : (
        <Card className="p-6">
          <ActionForm action={deleteAccountAction} className="flex flex-col gap-4">
            <Field label="Your password" name="password" type="password" autoComplete="current-password" required />
            <Field label="Type DELETE to confirm" name="confirm" autoComplete="off" required />
            <SubmitButton variant="danger" pendingText="Deleting…">Delete my account for good</SubmitButton>
          </ActionForm>
        </Card>
      )}
    </main>
  );
}
