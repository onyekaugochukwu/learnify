import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, users } from "@/db/schema";
import { Card, PageTitle } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { ADMIN_ROLES, requireSchoolRole } from "@/lib/tenancy";

export const metadata = { title: "Activity log" };

export default async function ActivityPage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const rows = await db
    .select({ a: auditLogs, u: users })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorId))
    .where(eq(auditLogs.schoolId, school.id))
    .orderBy(desc(auditLogs.createdAt))
    .limit(300);
  return (
    <>
      <PageTitle title="Activity log" subtitle="Code redemptions, access changes, grading and settings changes. Latest 300 entries." />
      <Card className="px-5">
        {rows.map(({ a, u }) => (
          <div key={a.id} className="flex flex-wrap justify-between gap-3 border-b border-line-soft py-3 text-sm last:border-0">
            <span className="text-[#4A4D55]"><strong className="text-ink">{u ? (u.id === user.id ? "You" : displayName(u)) : "System"}</strong> {a.summary}</span>
            <span className="text-muted">{fmtDateTime(a.createdAt)}</span>
          </div>
        ))}
        {rows.length === 0 && <p className="py-6 text-sm text-muted">No activity yet.</p>}
      </Card>
    </>
  );
}
