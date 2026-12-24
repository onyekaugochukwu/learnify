import { resetPasswordAction } from "@/actions/auth";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field } from "@/components/ui";

export const metadata = { title: "Choose a new password" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <main className="mx-auto max-w-[440px] px-6 py-14">
      <Card className="p-8">
        <h1 className="mb-6 text-[26px] font-semibold">Choose a new password</h1>
        <ActionForm action={resetPasswordAction} className="flex flex-col gap-4">
          <input type="hidden" name="token" value={token ?? ""} />
          <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={10} required hint="At least 10 characters." />
          <Field label="Repeat password" name="confirm" type="password" autoComplete="new-password" required />
          <SubmitButton size="lg">Save password</SubmitButton>
        </ActionForm>
      </Card>
    </main>
  );
}
