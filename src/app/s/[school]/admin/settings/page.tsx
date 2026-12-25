import { updateSchoolAction } from "@/actions/school";
import { ActionForm, SubmitButton } from "@/components/form";
import { Card, Checkbox, Field, PageTitle, TextArea, btn } from "@/components/ui";
import { fileUrl } from "@/lib/storage";
import { ADMIN_ROLES, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "School settings" };

export default async function SettingsPage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, role } = await requireSchoolRole(slug, ADMIN_ROLES);
  return (
    <>
      <PageTitle title="School settings" subtitle={`Your school lives at /s/${school.slug}.`} />
      <Card className="p-6">
        <ActionForm action={updateSchoolAction} className="flex flex-col gap-4">
          <input type="hidden" name="school" value={slug} />
          <Field label="School name" name="name" defaultValue={school.name} required />
          <Field label="Headline" name="tagline" defaultValue={school.tagline ?? ""} maxLength={140} hint="The big line at the top of your school page." />
          <TextArea label="About the school (Markdown)" name="description" rows={5} defaultValue={school.description ?? ""} />
          <TextArea label="How to get or renew a code" name="contactInfo" rows={3} defaultValue={school.contactInfo ?? ""} hint="Shown to students without a code and to those renewing, e.g. your price, bank details, and how to send proof of payment." />
          <Field label="WhatsApp number for renewals (optional)" name="whatsapp" defaultValue={school.whatsapp ? `+${school.whatsapp}` : ""} placeholder="+234 803 123 4567" hint="Learners get a button that opens a chat with a message about their course already typed." />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] items-end gap-4">
            <Field label="Brand colour" name="accentColor" type="color" defaultValue={school.accentColor} className="[&_input]:h-11 [&_input]:p-1" />
            <Field label={school.logoKey ? "Replace logo" : "Logo"} name="logo" type="file" accept="image/png,image/jpeg,image/webp" hint="Square, at least 128 × 128." />
          </div>
          {school.logoKey && (
            <div className="flex items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(school.logoKey)!} alt="Current logo" className="h-14 w-14 rounded-lg object-cover" />
              <Checkbox name="removeLogo" label="Remove logo" />
            </div>
          )}
          <div><SubmitButton pendingText="Saving…">Save settings</SubmitButton></div>
        </ActionForm>
      </Card>
      <Card className="flex flex-col gap-3 p-6" data-testid="school-export">
        <h2 className="text-lg font-semibold">Export everything</h2>
        <p className="text-sm text-muted">
          A zip of all your school’s records as spreadsheet files: courses and every lesson’s text, members, codes, access, progress, quiz answers, assignments, certificates, discussions, AI tutor questions, activity and the activity log. Useful for your own records, or to move elsewhere.
        </p>
        {role === "OWNER" ? (
          <>
            <a href={schoolPath(slug, "/admin/export")} className={`${btn("outline", "sm")} w-fit`} download>Download a full export</a>
            <p className="text-xs text-muted">It includes learners’ personal data: keep it safe. Each download is recorded in the activity log.</p>
          </>
        ) : (
          <p className="text-sm">Only the school’s owner can download it, because it includes every learner’s personal data.</p>
        )}
      </Card>
    </>
  );
}
