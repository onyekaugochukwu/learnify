import { redirect } from "next/navigation";
import { schoolPath } from "@/lib/tenancy";

/** The tutor queue moved into AI review. */
export default async function OldTutorPage({ params }: { params: Promise<{ school: string }> }) {
  redirect(schoolPath((await params).school, "/admin/review?tab=tutor"));
}
