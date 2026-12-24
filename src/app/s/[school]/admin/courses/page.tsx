import Link from "next/link";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { createCourseAction } from "@/actions/courses";
import { db } from "@/db";
import { courses, enrollments, users } from "@/db/schema";
import { ActionForm, SubmitButton } from "@/components/form";
import { Badge, Card, Empty, PageTitle, inputCls } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { isAdminRole, requireSchoolRole, schoolPath } from "@/lib/tenancy";

export const metadata = { title: "Courses" };

export default async function CoursesAdmin({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, role, user } = await requireSchoolRole(slug);
  const admin = isAdminRole(role);
  const list = await db
    .select({ c: courses, u: users })
    .from(courses)
    .leftJoin(users, eq(users.id, courses.instructorId))
    .where(and(eq(courses.schoolId, school.id), ...(admin ? [] : [eq(courses.instructorId, user.id)])))
    .orderBy(asc(courses.title));
  const ids = list.map((x) => x.c.id);
  const enrolled = ids.length
    ? await db.select({ id: enrollments.courseId, n: count() }).from(enrollments).where(inArray(enrollments.courseId, ids)).groupBy(enrollments.courseId)
    : [];
  return (
    <>
      <PageTitle title="Courses" subtitle={admin ? "All courses in this school." : "Courses you teach."} />
      <Card className="p-5">
        <ActionForm action={createCourseAction} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="school" value={slug} />
          <div className="flex min-w-0 grow flex-col gap-1.5">
            <label htmlFor="title" className="text-sm font-semibold">New course</label>
            <input id="title" name="title" required minLength={3} placeholder="Course title" className={inputCls} />
          </div>
          <SubmitButton>Create course</SubmitButton>
        </ActionForm>
      </Card>
      {list.length === 0 ? (
        <Empty title="No courses yet">Create your first course above. It stays a draft until you publish it.</Empty>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-5">
          {list.map(({ c, u }) => (
            <Link key={c.id} href={schoolPath(slug, `/admin/courses/${c.id}`)}>
              <Card className="flex h-full flex-col overflow-hidden transition hover:border-[var(--accent)]">
                <div className="h-2" style={{ background: c.coverColor }} />
                <div className="flex grow flex-col gap-2 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={c.status === "PUBLISHED" ? "green" : "grey"}>{c.status === "PUBLISHED" ? "Published" : "Draft"}</Badge>
                    <span className="text-[13px] text-muted">{Number(enrolled.find((e) => e.id === c.id)?.n ?? 0)} enrolled</span>
                  </div>
                  <h2 className="text-lg font-semibold">{c.title}</h2>
                  <p className="text-sm text-muted">{u ? displayName(u) : "No instructor"}</p>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
