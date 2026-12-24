import Link from "next/link";
import { togglePublishAction } from "@/actions/courses";
import { SubmitButton } from "@/components/form";
import { Badge, LinkButton, cx } from "@/components/ui";
import type { Course } from "@/db/schema";
import { schoolPath } from "@/lib/tenancy";

export function CourseHeader({ slug, course, active }: { slug: string; course: Course; active: "curriculum" | "settings" | "knowledge" | "insights" }) {
  const base = schoolPath(slug, `/admin/courses/${course.id}`);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="mb-1 text-[13px] text-muted">
            <Link href={schoolPath(slug, "/admin/courses")} className="text-[var(--accent)]">Courses</Link> / Editing
          </p>
          <h1 className="text-[28px] leading-tight font-semibold">{course.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={course.status === "PUBLISHED" ? "green" : "grey"}>{course.status === "PUBLISHED" ? "Published" : "Draft"}</Badge>
          <LinkButton href={schoolPath(slug, `/learn/${course.slug}`)} variant="outline">Preview as student</LinkButton>
          <LinkButton href={schoolPath(slug, `/learn/${course.slug}`)} variant="outline" title="Open the lesson player, then press Start live huddle or Start code-along">Go live</LinkButton>
          <form action={togglePublishAction}>
            <input type="hidden" name="courseId" value={course.id} />
            <SubmitButton variant={course.status === "PUBLISHED" ? "outline" : "primary"}>{course.status === "PUBLISHED" ? "Unpublish" : "Publish"}</SubmitButton>
          </form>
        </div>
      </div>
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
        {[
          ["curriculum", "Curriculum", base],
          ["settings", "Details, cover & certificate", `${base}/settings`],
          ["knowledge", "Knowledge base", `${base}/knowledge`],
          ["insights", "Insights", `${base}/insights`],
        ].map(([id, label, href]) => (
          <Link key={id} role="tab" aria-selected={active === id} href={href} className={cx("px-3.5 py-2.5 text-sm", active === id ? "border-b-2 border-[var(--accent)] font-semibold" : "text-muted")}>
            {label}
          </Link>
        ))}
      </div>
    </div>
  );
}
