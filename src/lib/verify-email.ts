import "server-only";
import { createAuthToken } from "./auth";
import { env } from "./env";
import { sendMail } from "./mail";

/** Kept out of the server-actions file: everything exported there can be called from a browser. */
export async function sendVerificationEmail(userId: string, email: string, firstName: string) {
  const token = await createAuthToken(userId, "VERIFY_EMAIL");
  await sendMail({
    to: email,
    subject: `Confirm your email for ${env.appName}`,
    lines: [`Hi ${firstName},`, `Please confirm your email address to finish setting up your ${env.appName} account.`],
    action: { label: "Confirm email", url: `${env.appUrl}/verify-email?token=${token}` },
  });
}
