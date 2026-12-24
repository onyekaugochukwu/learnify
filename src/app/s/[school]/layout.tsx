import { Alert } from "@/components/ui";
import { loadVisibleSchool } from "@/lib/tenancy";

export default async function SchoolLayout({ children, params }: { children: React.ReactNode; params: Promise<{ school: string }> }) {
  const { school: slug } = await params;
  const { school } = await loadVisibleSchool(slug);
  return (
    <div style={{ ["--accent" as string]: school.accentColor }} className="min-h-screen">
      {school.status !== "ACTIVE" && (
        <div className="no-print px-4 pt-3">
          <Alert tone="warn">
            {school.status === "PENDING" && "This school is waiting for platform approval. Only your team can see it for now."}
            {school.status === "REJECTED" && "This school wasn't approved, so only your team can see it."}
            {school.status === "SUSPENDED" && "This school is suspended and hidden from students."}
          </Alert>
        </div>
      )}
      {children}
    </div>
  );
}
