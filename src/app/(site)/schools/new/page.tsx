import { requestSchoolAction } from "@/actions/school";
import { ActionForm, SubmitButton } from "@/components/form";
import { Alert, Card, Field, TextArea } from "@/components/ui";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Start a school" };

export default async function NewSchool() {
  const user = await requireUser("/schools/new");
  return (
    <main className="mx-auto max-w-[620px] px-6 py-12">
      <Card className="p-8">
        <h1 className="text-[28px] font-semibold">Start a school</h1>
        <p className="mt-1 mb-6 text-[15px] text-muted">
          Tell us about your school. The platform team reviews each request; you can build courses while you wait, and
          students can see the school once it&apos;s approved.
        </p>
        {!user.emailVerifiedAt && (
          <div className="mb-5">
            <Alert tone="warn">Confirm your email address before sending a request. Check your inbox for our link.</Alert>
          </div>
        )}
        <ActionForm action={requestSchoolAction} className="flex flex-col gap-4">
          <Field label="School name" name="name" required maxLength={80} />
          <Field label="Web address" name="slug" placeholder="e.g. acme" hint="Your school will live at /s/your-address. Leave empty to use the name." maxLength={40} />
          <Field label="Tagline (optional)" name="tagline" maxLength={140} />
          <TextArea label="What will you teach?" name="description" required minLength={20} maxLength={1000} hint="Who it's for and what kind of courses you'll offer." />
          <SubmitButton size="lg">Send request</SubmitButton>
        </ActionForm>
      </Card>
    </main>
  );
}
