import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for secrets at rest (AI provider API keys). The key comes from APP_SECRET,
 * so a stolen database alone doesn't reveal the keys. Ported from Accord's crypto.ts.
 */
function key() {
  const secret = process.env.APP_SECRET ?? "";
  if (secret.length < 16)
    throw new Error("APP_SECRET is not set (or shorter than 16 characters). Add it to .env to store API keys.");
  return createHash("sha256").update(secret).digest();
}

export function hasAppSecret() {
  return (process.env.APP_SECRET ?? "").length >= 16;
}

export function encryptSecret(plain: string): string {
  if (!plain) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${data.toString("base64url")}`;
}

export function decryptSecret(payload: string | null | undefined): string {
  if (!payload || !hasAppSecret()) return "";
  const [version, iv, tag, data] = payload.split(".");
  if (version !== "v1" || !iv || !tag || !data) return "";
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}
