import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/ratelimit";
import { exportSchool } from "@/lib/school-export";
import { requireSchoolRole } from "@/lib/tenancy";

/** Owner only: everything the school has, as a zip. */
export async function GET(_: Request, { params }: { params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school, user } = await requireSchoolRole(slug, ["OWNER"]);
  if (!(await rateLimit(`school-export:${school.id}`, 3, 3600))) return new Response("This school was exported a few times in the last hour. Please try again later.", { status: 429 });
  const { zip, counts } = await exportSchool(school.id);
  await audit({ schoolId: school.id, actorId: user.id, action: "school.exported", summary: "downloaded a full export of the school’s data", meta: counts });
  return new Response(new Blob([zip as BlobPart], { type: "application/zip" }), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${school.slug}-learnify-export-${new Date().toISOString().slice(0, 10)}.zip"`,
      "cache-control": "private, no-store",
    },
  });
}
