import { requestResetAction } from "@/actions/auth";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Field } from "@/components/ui";

export const metadata = { title: "Reset password" };

export default function ForgotPage() {
  return (
    <main className="mx-auto max-w-[440px] px-6 py-14">
      <Card className="p-8">
        <h1 className="text-[26px] font-semibold">Reset your password</h1>
        <p className="mt-1 mb-6 text-[15px] text-muted">We&apos;ll email you a link to choose a new one.</p>
        <ActionForm action={requestResetAction} className="flex flex-col gap-4">
          <Field label="Email" name="email" type="email" autoComplete="email" required />
          <SubmitButton size="lg">Send reset link</SubmitButton>
        </ActionForm>
      </Card>
    </main>
  );
}
