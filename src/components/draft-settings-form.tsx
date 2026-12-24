import { saveDraftSettingsAction } from "@/actions/drafts";
import type { DraftSettings } from "@/db/schema";
import { ActionForm, SubmitButton } from "./form";
import { Checkbox, Field } from "./ui";

export function DraftSettingsForm({ school, settings, hasChat }: { school: string; settings: DraftSettings; hasChat: boolean }) {
  return (
    <ActionForm action={saveDraftSettingsAction} className="flex flex-col gap-4">
      <input type="hidden" name="school" value={school} />
      <Checkbox
        name="enabled"
        defaultChecked={settings.enabled}
        label={<><strong>Draft a reply</strong> when a student starts a lesson discussion{!hasChat && <span className="text-warn-ink"> (add a chat model above first)</span>}</>}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
        <Field id="draft-claimMinutes" label="A reviewer&apos;s claim lasts (minutes)" name="claimMinutes" type="number" min={1} max={240} defaultValue={settings.claimMinutes} hint="Others see who is reviewing until then." />
        <Field id="draft-dailyLimit" label="Drafts for the whole school per day" name="dailyLimit" type="number" min={0} defaultValue={settings.dailyLimit} hint="0 means no limit. Past it, questions wait for a person as usual." />
      </div>
      <p className="text-[13px] text-muted">
        Drafts can use staff-only sources (answer keys, marking notes) to check correctness. Those sources are never shown to students, and their markers are removed when a reply is posted.
      </p>
      <div><SubmitButton>Save</SubmitButton></div>
    </ActionForm>
  );
}
