import { redirect } from "next/navigation";
import { Card, Field } from "@/components/ui";
import { btn } from "@/components/ui";

export const metadata = { title: "Verify a certificate" };

export default async function VerifyLookup({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  if (id) redirect(`/certificates/${encodeURIComponent(id.trim().toUpperCase())}`);
  return (
    <main className="mx-auto max-w-[480px] px-6 py-14">
      <Card className="p-8">
        <h1 className="text-[26px] font-semibold">Verify a certificate</h1>
        <p className="mt-1 mb-6 text-[15px] text-muted">Enter the certificate ID printed at the bottom of the certificate.</p>
        <form className="flex flex-col gap-4">
          <Field label="Certificate ID" name="id" placeholder="LRN-C-XXXX-XXXX" required className="font-display" />
          <button className={btn("dark", "lg")}>Check</button>
        </form>
      </Card>
    </main>
  );
}
