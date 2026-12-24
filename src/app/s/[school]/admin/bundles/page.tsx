import { asc, eq, inArray } from "drizzle-orm";
import { deleteBundleAction, saveBundleAction } from "@/actions/access";
import { db } from "@/db";
import { bundleCourses, bundles, courses, type Course } from "@/db/schema";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/form";
import { Badge, Card, Checkbox, Empty, Field, PageTitle } from "@/components/ui";
import { ADMIN_ROLES, requireSchoolRole } from "@/lib/tenancy";

export const metadata = { title: "Bundles" };

function BundleForm({ slug, cs, bundle, selected }: { slug: string; cs: Course[]; bundle?: typeof bundles.$inferSelect; selected?: string[] }) {
  return (
    <ActionForm action={saveBundleAction} resetOnSuccess={!bundle} className="flex flex-col gap-3.5">
      <input type="hidden" name="school" value={slug} />
      {bundle && <input type="hidden" name="bundleId" value={bundle.id} />}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
        <Field label="Title" name="title" defaultValue={bundle?.title} required />
        <Field label="Short description" name="description" defaultValue={bundle?.description ?? ""} />
        <Field label="Card colour" name="coverColor" type="color" defaultValue={bundle?.coverColor ?? "#9A3412"} className="[&_input]:h-11 [&_input]:p-1" />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Courses in this bundle</legend>
        {cs.map((c) => <Checkbox key={c.id} name="courseIds" value={c.id} defaultChecked={selected?.includes(c.id)} label={c.title} />)}
      </fieldset>
      <Checkbox name="published" defaultChecked={bundle?.published ?? true} label="Show on the school page" />
      <div><SubmitButton>{bundle ? "Save bundle" : "Create bundle"}</SubmitButton></div>
    </ActionForm>
  );
}

export default async function BundlesPage({ params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await requireSchoolRole(slug, ADMIN_ROLES);
  const cs = await db.select().from(courses).where(eq(courses.schoolId, school.id)).orderBy(asc(courses.title));
  const bs = await db.select().from(bundles).where(eq(bundles.schoolId, school.id)).orderBy(asc(bundles.title));
  const links = bs.length ? await db.select().from(bundleCourses).where(inArray(bundleCourses.bundleId, bs.map((b) => b.id))) : [];
  return (
    <>
      <PageTitle title="Bundles" subtitle="Group courses so one access code unlocks all of them." />
      {bs.length === 0 && <Empty title="No bundles yet">Create one below, then make access codes for it.</Empty>}
      {bs.map((b) => {
        const sel = links.filter((l) => l.bundleId === b.id).map((l) => l.courseId);
        return (
          <Card key={b.id} className="p-5">
            <details>
              <summary className="flex cursor-pointer flex-wrap items-center gap-3">
                <span className="h-4 w-4 rounded" style={{ background: b.coverColor }} />
                <span className="font-display text-lg font-semibold">{b.title}</span>
                <span className="text-sm text-muted">{sel.length} courses</span>
                {!b.published && <Badge>Hidden</Badge>}
                <span className="ml-auto text-sm font-semibold text-[var(--accent)]">Edit</span>
              </summary>
              <div className="mt-4 border-t border-line-soft pt-4">
                <BundleForm slug={slug} cs={cs} bundle={b} selected={sel} />
                <form action={deleteBundleAction} className="mt-3">
                  <input type="hidden" name="school" value={slug} />
                  <input type="hidden" name="bundleId" value={b.id} />
                  <ConfirmButton message={`Delete the bundle “${b.title}”? Codes made for it will stop working.`}>Delete bundle</ConfirmButton>
                </form>
              </div>
            </details>
          </Card>
        );
      })}
      <Card className="p-5">
        <h2 className="mb-3.5 text-[17px] font-semibold">New bundle</h2>
        {cs.length === 0 ? <p className="text-sm text-muted">Create some courses first.</p> : <BundleForm slug={slug} cs={cs} />}
      </Card>
    </>
  );
}
