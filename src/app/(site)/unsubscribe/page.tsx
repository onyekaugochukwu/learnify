import { eq } from "drizzle-orm";
import { setEmailPrefFromLinkAction } from "@/actions/email-prefs";
import { db } from "@/db";
import { memberships, schools } from "@/db/schema";
import { SubmitButton } from "@/components/form";
import { Card } from "@/components/ui";
import { verifyPrefToken } from "@/lib/email-prefs";

export const metadata = { title: "Email settings", robots: { index: false } };

const WHAT = { nudges: "reminders from staff about your courses", digest: "the weekly summary email" } as const;

/**
 * Opened from an email's footer. Changing the setting takes a button press, so link scanners in
 * mail systems can't unsubscribe people by opening the link.
 */
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { m = "", k = "", t = "", done } = await searchParams;
  const valid = verifyPrefToken(m, k, t);
  const [row] = valid ? await db.select({ school: schools.name, nudges: memberships.emailNudges, digest: memberships.emailDigest }).from(memberships).innerJoin(schools, eq(schools.id, memberships.schoolId)).where(eq(memberships.id, m)).limit(1) : [];
  return (
    <main className="mx-auto flex max-w-[520px] flex-col gap-5 px-6 py-14">
      <Card className="flex flex-col gap-4 p-7" data-testid="unsubscribe">
        {!row ? (
          <>
            <h1 className="text-xl font-semibold">This link doesn’t work</h1>
            <p className="text-[15px] text-muted">It may be incomplete. Sign in and open Account to choose which emails you get.</p>
          </>
        ) : (
          <>
            {(() => {
              const kind = k as keyof typeof WHAT;
              const on = kind === "nudges" ? row.nudges : row.digest;
              return (
                <>
                  <h1 className="text-xl font-semibold">{done === "off" ? "Done: you won’t get these any more" : done === "on" ? "Turned back on" : on ? `Stop ${WHAT[kind]}?` : "These are already off"}</h1>
                  <p className="text-[15px] text-muted">
                    {on ? `You get ${WHAT[kind]} from ${row.school}.` : `You don’t get ${WHAT[kind]} from ${row.school}.`} Emails about your account, codes and certificates still arrive.
                  </p>
                  <form action={setEmailPrefFromLinkAction}>
                    <input type="hidden" name="m" value={m} />
                    <input type="hidden" name="k" value={k} />
                    <input type="hidden" name="t" value={t} />
                    <input type="hidden" name="on" value={on ? "0" : "1"} />
                    <SubmitButton variant={on ? "primary" : "outline"}>{on ? "Stop these emails" : "Turn them back on"}</SubmitButton>
                  </form>
                </>
              );
            })()}
          </>
        )}
      </Card>
    </main>
  );
}
