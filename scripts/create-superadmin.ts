/**
 * Creates (or promotes) a platform super-admin.
 *   npm run create-superadmin -- admin@example.com "Ada" "Okafor"
 * The password is read from SUPERADMIN_PASSWORD, or one is generated and printed.
 */
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/db/schema";

async function main() {
  const [email, firstName = "Platform", lastName = "Admin"] = process.argv.slice(2);
  if (!email) throw new Error('Usage: npm run create-superadmin -- you@example.com "First" "Last"');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool, { schema });
  const existing = await db.select().from(schema.users).where(eq(schema.users.email, email.toLowerCase()));
  if (existing[0]) {
    await db.update(schema.users).set({ isSuperAdmin: true }).where(eq(schema.users.id, existing[0].id));
    console.log(`${email} is now a platform admin (password unchanged).`);
  } else {
    const password = process.env.SUPERADMIN_PASSWORD || randomBytes(12).toString("base64url");
    await db.insert(schema.users).values({
      email: email.toLowerCase(),
      firstName,
      lastName,
      passwordHash: await bcrypt.hash(password, 12),
      isSuperAdmin: true,
      emailVerifiedAt: new Date(),
    });
    console.log(`Created platform admin ${email}`);
    if (!process.env.SUPERADMIN_PASSWORD) console.log(`Temporary password: ${password}\nChange it under Account after signing in.`);
  }
  await pool.end();
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
