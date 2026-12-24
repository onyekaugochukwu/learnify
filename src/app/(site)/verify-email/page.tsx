import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { Card, LinkButton } from "@/components/ui";
import { consumeAuthToken } from "@/lib/auth";

export const metadata = { title: "Confirm email" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const userId = token ? await consumeAuthToken(token, "VERIFY_EMAIL") : null;
  if (userId) await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, userId));
  return (
    <main className="mx-auto max-w-[480px] px-6 py-14">
      <Card className="p-8 text-center">
        <h1 className="text-[26px] font-semibold">{userId ? "Email confirmed" : "This link didn't work"}</h1>
        <p className="mt-2 mb-6 text-[15px] text-muted">
          {userId
            ? "Thanks, your email address is confirmed."
            : "It may have expired or already been used. Sign in and request a new confirmation email from your dashboard."}
        </p>
        <LinkButton href="/dashboard">Go to my schools</LinkButton>
      </Card>
    </main>
  );
}
