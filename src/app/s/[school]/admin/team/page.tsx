import { asc, eq, inArray, and } from "drizzle-orm";
import { addTeamMemberAction, removeTeamMemberAction } from "@/actions/school";
import { db } from "@/db";
import { memberships, users } from "@/db/schema";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/form";
import { Avatar, Badge, Card, Field, PageTitle, Select } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { ADMIN_ROLES, ROLE_LABEL, requireSchoolRole } from "@/lib/tenancy";

export const metadata = { title: "Team" };

export default async function TeamPage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, user } = await requireSchoolRole(slug, ADMIN_ROLES);
  const team = await db
    .select({ m: memberships, u: users })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.schoolId, school.id), inArray(memberships.role, ["OWNER", "ADMIN", "INSTRUCTOR"])))
    .orderBy(asc(memberships.role), asc(users.firstName));
  return (
    <>
      <PageTitle title="Team" subtitle="Admins manage everything. Instructors build and grade the courses assigned to them." />
      <Card className="px-5">
        {team.map(({ m, u }) => (
          <div key={m.id} className="flex flex-wrap items-center gap-3 border-b border-line-soft py-3.5 last:border-0">
            <Avatar name={displayName(u)} />
            <div className="min-w-0 grow">
              <p className="font-semibold">{displayName(u)} {u.id === user.id && <span className="font-normal text-muted">(you)</span>}</p>
              <p className="text-sm text-muted">{u.email}{u.signatureKey ? " · signature uploaded" : ""}</p>
            </div>
            <Badge tone={m.role === "OWNER" ? "green" : m.role === "ADMIN" ? "blue" : "grey"}>{ROLE_LABEL[m.role]}</Badge>
            {m.role !== "OWNER" && u.id !== user.id && (
              <form action={removeTeamMemberAction}>
                <input type="hidden" name="school" value={slug} />
                <input type="hidden" name="membershipId" value={m.id} />
                <ConfirmButton variant="ghost" message={`Remove ${displayName(u)} from the team? They keep any student access they have.`}>Remove</ConfirmButton>
              </form>
            )}
          </div>
        ))}
      </Card>
      <Card className="p-5">
        <h2 className="mb-3 text-[17px] font-semibold">Add a team member</h2>
        <ActionForm action={addTeamMemberAction} resetOnSuccess className="flex flex-col gap-3">
          <input type="hidden" name="school" value={slug} />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] items-end gap-3">
            <Field label="Email" name="email" type="email" required hint="They need a free account first." />
            <Select label="Role" name="role" options={[{ value: "INSTRUCTOR", label: "Instructor" }, { value: "ADMIN", label: "Admin" }]} />
          </div>
          <div><SubmitButton>Add to team</SubmitButton></div>
        </ActionForm>
      </Card>
    </>
  );
}
