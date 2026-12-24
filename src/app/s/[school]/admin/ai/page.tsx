import { embedNowAction, saveAiProviderAction } from "@/actions/ai";
import { SubmitButton } from "@/components/form";
import { ProviderForm } from "@/components/provider-form";
import { Alert, Card, PageTitle, ProgressBar } from "@/components/ui";
import { hasAppSecret } from "@/lib/crypto";
import { builtinStatus } from "@/lib/ai/local-embed";
import { CHAT_PRESETS, EMBEDDING_PRESETS, SEARCH_PRESETS } from "@/lib/ai/presets";
import { aiSummaries } from "@/lib/ai/providers";
import { embeddingProgress, kbState } from "@/lib/kb";
import { relative } from "@/lib/format";
import { ADMIN_ROLES, requireSchoolRole } from "@/lib/tenancy";
import { TutorSettingsForm } from "@/components/tutor-settings-form";
import { DraftSettingsForm } from "@/components/draft-settings-form";
import { getDraftSettings } from "@/lib/ai/drafts";
import { getTutorSettings } from "@/lib/ai/tutor";
import { db } from "@/db";
import { aiUsage } from "@/db/schema";
import { and, count, eq, gt, sum } from "drizzle-orm";

export const metadata = { title: "AI settings" };

export default async function AiSettingsPage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireSchoolRole(slug, ADMIN_ROLES);
  const s = await aiSummaries(school.id);
  const progress = await embeddingProgress(school.id);
  const status = kbState.status.get(school.id);
  const builtin = s.embedding?.provider === "builtin" ? builtinStatus() : null;
  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 100;
  const [tutor, drafts] = await Promise.all([getTutorSettings(school.id), getDraftSettings(school.id)]);
  const since = (days: number) => new Date(Date.now() - days * 86_400_000);
  const usage = async (days: number, kind = "tutor") =>
    (
      await db
        .select({ answers: count(), tin: sum(aiUsage.tokensIn), tout: sum(aiUsage.tokensOut) })
        .from(aiUsage)
        .where(and(eq(aiUsage.schoolId, school.id), eq(aiUsage.kind, kind), gt(aiUsage.createdAt, since(days))))
    )[0];
  const [day, month, draftMonth] = await Promise.all([usage(1), usage(30), usage(30, "draft")]);

  return (
    <>
      <PageTitle
        title="AI settings"
        subtitle="Your school's own AI account powers the tutor and drafted replies. Usage is billed by your provider, to your key."
      />
      {!hasAppSecret() && (
        <Alert tone="warn">The server has no APP_SECRET yet, so API keys can&apos;t be saved. Ask your platform admin to set it in the server&apos;s .env file.</Alert>
      )}
      {!s.chat && <Alert tone="info">AI features stay off until you add a chat model below. The knowledge base already works for search.</Alert>}

      <Card className="p-6">
        <h2 className="text-lg font-semibold">Chat model</h2>
        <p className="mt-1 mb-4 text-sm text-muted">Writes tutor answers and drafted replies. Any OpenAI-compatible service works, plus Anthropic&apos;s Claude.</p>
        <ProviderForm action={saveAiProviderAction} school={slug} kind="chat" presets={CHAT_PRESETS} summary={s.chat} />
      </Card>

      <Card className="p-6">
        <h2 className="text-lg font-semibold">AI tutor</h2>
        <p className="mt-1 mb-4 text-sm text-muted">A private chat in every lesson that answers from the course&apos;s knowledge base, with sources.</p>
        <TutorSettingsForm school={slug} settings={tutor} hasChat={!!s.chat} />
        <p className="mt-5 border-t border-line-soft pt-4 text-sm text-muted">
          Usage: <strong className="text-ink">{Number(day.answers)}</strong> answers in the last 24 hours ·{" "}
          <strong className="text-ink">{Number(month.answers)}</strong> in 30 days, about{" "}
          {Math.round((Number(month.tin ?? 0) + Number(month.tout ?? 0)) / 1000).toLocaleString()}k tokens.
        </p>
      </Card>

      <Card className="p-6">
        <h2 className="text-lg font-semibold">Drafted discussion replies</h2>
        <p className="mt-1 mb-4 text-sm text-muted">
          The AI drafts a reply to each new student question in a lesson discussion. Staff review it under <strong>AI review</strong>; nothing is posted without approval.
        </p>
        <DraftSettingsForm school={slug} settings={drafts} hasChat={!!s.chat} />
        <p className="mt-5 border-t border-line-soft pt-4 text-sm text-muted">
          <strong className="text-ink">{Number(draftMonth.answers)}</strong> drafts in the last 30 days, about{" "}
          {Math.round((Number(draftMonth.tin ?? 0) + Number(draftMonth.tout ?? 0)) / 1000).toLocaleString()}k tokens.
        </p>
      </Card>

      <Card className="p-6">
        <h2 className="text-lg font-semibold">Embeddings</h2>
        <p className="mt-1 mb-4 text-sm text-muted">
          Lets search find passages that say the same thing in different words. Search always combines it with keyword search.
        </p>
        <ProviderForm action={saveAiProviderAction} school={slug} kind="embedding" presets={EMBEDDING_PRESETS} summary={s.embedding} />
        {progress.model && (
          <div className="mt-5 flex flex-col gap-2 border-t border-line-soft pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                {progress.done} of {progress.total} passages ready for meaning-based search
                {builtin && builtin.state !== "ready" && (
                  <span className="text-muted">
                    {" "}· built-in model:{" "}
                    {builtin.state === "downloading"
                      ? `downloading (${Math.round(builtin.received / 1e6)} MB)`
                      : builtin.state === "error"
                        ? `error: ${builtin.error}`
                        : builtin.state === "loading"
                          ? "loading"
                          : "downloads on first use"}
                  </span>
                )}
              </span>
              {progress.done < progress.total && (
                <form action={embedNowAction}>
                  <input type="hidden" name="school" value={slug} />
                  <SubmitButton size="sm" variant="outline">Catch up now</SubmitButton>
                </form>
              )}
            </div>
            <ProgressBar value={pct} />
            {status?.error && <p className="text-[13px] text-warn-ink">Paused {relative(status.at)}: {status.error}. It retries every hour, or press Catch up now.</p>}
          </div>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="text-lg font-semibold">Web search</h2>
        <p className="mt-1 mb-4 text-sm text-muted">
          Optional. Lets the AI add results from the web to course material, limited to the sites you list. Off by default.
        </p>
        <ProviderForm action={saveAiProviderAction} school={slug} kind="search" presets={SEARCH_PRESETS} summary={s.search} />
      </Card>
    </>
  );
}
