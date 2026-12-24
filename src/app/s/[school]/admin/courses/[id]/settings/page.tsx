import { and, eq, inArray } from "drizzle-orm";
import { deleteCourseAction, updateCourseAction } from "@/actions/courses";
import { db } from "@/db";
import { memberships, users } from "@/db/schema";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/form";
import { Card, Checkbox, Field, Select, TextArea } from "@/components/ui";
import { displayName } from "@/lib/auth";
import { fileUrl } from "@/lib/storage";
import { isAdminRole } from "@/lib/tenancy";
import { CourseHeader } from "../course-tabs";
import { loadEditableCourse } from "../load";

export const metadata = { title: "Course settings" };

export default async function CourseSettings({ params }: { params: Promise<{ school: string; id: string }> }) {
  const { school: slug, id } = await params;
  const { course, school, role } = await loadEditableCourse(slug, id);
  const admin = isAdminRole(role);
  const staff = admin
    ? await db
        .select({ u: users })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(and(eq(memberships.schoolId, school.id), inArray(memberships.role, ["OWNER", "ADMIN", "INSTRUCTOR"])))
    : [];
  const instructor = course.instructorId ? (await db.select().from(users).where(eq(users.id, course.instructorId)))[0] : null;

  return (
    <>
      <CourseHeader slug={slug} course={course} active="settings" />
      <Card className="p-6">
        <ActionForm action={updateCourseAction} className="flex flex-col gap-4">
          <input type="hidden" name="courseId" value={course.id} />
          <Field label="Title" name="title" defaultValue={course.title} required />
          <Field label="Web address" name="slug" defaultValue={course.slug} hint={`/s/${slug}/courses/${course.slug}`} />
          <Field label="Short summary" name="summary" defaultValue={course.summary ?? ""} maxLength={300} hint="Shown under the title on the course page." />
          <TextArea label="Description (Markdown)" name="description" rows={8} defaultValue={course.description ?? ""} hint="What students will learn, who it's for, what they need." />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
            <Select label="Status" name="status" defaultValue={course.status} options={[{ value: "DRAFT", label: "Draft (hidden)" }, { value: "PUBLISHED", label: "Published" }]} />
            {admin ? (
              <Select
                label="Instructor"
                name="instructorId"
                defaultValue={course.instructorId ?? ""}
                options={[{ value: "", label: "No instructor" }, ...staff.map(({ u }) => ({ value: u.id, label: displayName(u) }))]}
              />
            ) : (
              <Field label="Instructor" name="_instructor" value={instructor ? displayName(instructor) : "—"} disabled />
            )}
            <Field label="Card colour" name="coverColor" type="color" defaultValue={course.coverColor} className="[&_input]:h-11 [&_input]:p-1" />
          </div>
          {course.coverKey && (
            <div className="flex items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(course.coverKey)!} alt="Current cover" className="h-20 w-36 rounded-lg object-cover" />
              <Checkbox name="removeCover" label="Remove cover image" />
            </div>
          )}
          <Field label={course.coverKey ? "Replace cover image" : "Cover image (optional)"} name="cover" type="file" accept="image/png,image/jpeg,image/webp" hint="Landscape, about 1200 × 600. Without one, the card uses the colour above." />
          <div className="rounded-xl border border-line-soft bg-paper p-4">
            <Checkbox name="certificateEnabled" defaultChecked={course.certificateEnabled} label={<><strong>Issue a certificate</strong> when a student completes every lesson</>} />
            <p className="mt-2 pl-7 text-[13px] text-muted">
              The certificate shows the instructor&apos;s name and, if they&apos;ve uploaded one under Account, their signature.
              {instructor && !instructor.signatureKey && ` ${displayName(instructor)} hasn't uploaded a signature yet.`}
            </p>
          </div>
          <div><SubmitButton pendingText="Saving…">Save course</SubmitButton></div>
        </ActionForm>
      </Card>
      {admin && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <p className="font-semibold">Delete course</p>
            <p className="text-sm text-muted">Removes the course, lessons, progress and certificates. Use Unpublish to hide it instead.</p>
          </div>
          <form action={deleteCourseAction}>
            <input type="hidden" name="courseId" value={course.id} />
            <ConfirmButton size="md" message={`Delete “${course.title}” permanently? Students lose access and certificates for it become invalid. This can't be undone.`}>
              Delete course
            </ConfirmButton>
          </form>
        </Card>
      )}
    </>
  );
}
