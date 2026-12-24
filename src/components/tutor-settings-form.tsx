import { saveTutorSettingsAction } from "@/actions/tutor";
import type { TutorSettings } from "@/db/schema";
import { ActionForm, SubmitButton } from "./form";
import { Checkbox, Field, TextArea } from "./ui";

export function TutorSettingsForm({ school, settings, hasChat }: { school: string; settings: TutorSettings; hasChat: boolean }) {
  return (
    <ActionForm action={saveTutorSettingsAction} className="flex flex-col gap-4">
      <input type="hidden" name="school" value={school} />
      <Checkbox
        name="enabled"
        defaultChecked={settings.enabled}
        label={<><strong>Turn on the AI tutor</strong> for students with active access{!hasChat && <span className="text-warn-ink"> (add a chat model above first)</span>}</>}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <Field label="Name students see" name="name" defaultValue={settings.name} maxLength={40} />
        <Field label="Answers per student per day" name="dailyLimit" type="number" min={0} defaultValue={settings.dailyLimit} hint="0 means no limit." />
        <Field label="Answers for the whole school per day" name="schoolDailyLimit" type="number" min={0} defaultValue={settings.schoolDailyLimit} hint="Caps your bill. 0 means no limit." />
      </div>
      <TextArea label="Personality and teaching style" name="personality" rows={3} defaultValue={settings.personality} />
      <div className="rounded-xl border border-line-soft bg-paper p-4">
        <Checkbox name="webSearch" defaultChecked={settings.webSearch} label={<><strong>Let the tutor search the web</strong> when the course material doesn&apos;t cover a question (uses the web search set up above)</>} />
        <div className="mt-3 grid grid-cols-[1fr_180px] gap-3 pl-7">
          <Field label="Only these websites" name="webDomains" defaultValue={settings.webDomains.join(", ")} placeholder="Leave empty to use the school's list" />
          <Field label="Searches per student per day" name="webDailyLimit" type="number" min={0} defaultValue={settings.webDailyLimit} />
        </div>
      </div>
      <p className="text-[13px] text-muted">
        Students are told the tutor is an AI, that its answers aren&apos;t checked, and that staff can read their chats. Every answer has an
        &ldquo;Ask my instructor&rdquo; button. Quiz questions are never in its material.
      </p>
      <div><SubmitButton>Save tutor settings</SubmitButton></div>
    </ActionForm>
  );
}
