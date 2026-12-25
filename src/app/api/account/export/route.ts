import { exportUserData } from "@/lib/account-data";
import { getCurrentUser } from "@/lib/auth";
import { rateLimit } from "@/lib/ratelimit";

/** The signed-in person's own data, as a JSON file. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  if (!(await rateLimit(`export:${user.id}`, 5, 3600))) return new Response("You’ve downloaded your data a few times already. Please try again in an hour.", { status: 429 });
  const data = await exportUserData(user.id);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="learnify-my-data-${new Date().toISOString().slice(0, 10)}.json"`,
      "cache-control": "private, no-store",
    },
  });
}
