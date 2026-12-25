"use server";

import { redirect } from "next/navigation";
import { alert, alertsConfigured } from "@/lib/alerts";
import { requireSuperAdmin } from "@/lib/auth";

/** Super-admin: send a test alert to every configured channel. */
export async function testAlertAction() {
  const user = await requireSuperAdmin();
  if (!alertsConfigured()) redirect("/platform?tab=system&alert=none");
  const r = await alert({ source: "test", title: "This is a test alert", detail: `Sent by ${user.email} from Platform admin → System. If you can read this, alerts work.` }, { force: true });
  redirect(`/platform?tab=system&alert=${r.webhook || r.email ? "sent" : "failed"}&webhook=${r.webhook ? 1 : 0}&email=${r.email ? 1 : 0}`);
}
