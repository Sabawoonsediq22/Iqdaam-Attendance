import { config } from "dotenv";

config({ path: "./.env.local" });

import { randomBytes } from "crypto";
import postgres from "postgres";
import { hash } from "bcryptjs";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL environment variable is required");
}

/** "john.doe@example.com" -> "John Doe" (only used for a fresh account). */
function nameFromEmail(email: string): string {
  const local = email.split("@")[0].replace(/[._-]+/g, " ").trim();
  if (!local) return "Admin";
  return local
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * Create (or repair) the instance's administrator account.
 *
 * Why a script instead of "first person to sign up wins": open registration
 * makes the first account a race — whoever reaches `/api/auth/register`
 * first on a fresh instance becomes an admin. Seeding moves that decision to
 * someone with `DATABASE_URL`, i.e. operator access, and lets registration
 * stay fail-closed (see `SEED_ADMIN_EMAIL` in the register route).
 *
 * Idempotent and safe to re-run:
 *   - account already an approved admin -> no change;
 *   - account exists but is a teacher or unapproved -> promoted, never
 *     duplicated;
 *   - no account yet -> created with `SEED_ADMIN_PASSWORD`, or a generated
 *     password printed exactly once;
 *   - an existing password is never overwritten (nobody gets locked out).
 *
 * Usage:
 *   SEED_ADMIN_EMAIL=you@example.com npm run seed:admin
 *   SEED_ADMIN_EMAIL=you@example.com SEED_ADMIN_PASSWORD=... npm run seed:admin
 *
 * Set `SEED_ADMIN_EMAIL` as a permanent environment variable too: while it
 * is set, registering can never bootstrap an admin account.
 */
async function seedAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) {
    console.error("SEED_ADMIN_EMAIL is not set.");
    console.error(
      "Example: SEED_ADMIN_EMAIL=you@example.com npm run seed:admin"
    );
    process.exitCode = 1;
    return;
  }

  const sql = postgres(process.env.DATABASE_URL!, { onnotice: () => {} });

  try {
    const existing = await sql`
      select id, name, role, is_approved
        from users
       where lower(email) = ${email}
       limit 1
    `;

    if (existing.length > 0) {
      const user = existing[0];
      if (user.role === "admin" && user.is_approved) {
        console.log(`Already an approved admin: ${user.name} <${email}>`);
        return;
      }

      await sql`
        update users
           set role = 'admin', is_approved = true
         where id = ${user.id}
      `;
      console.log(
        `Promoted ${user.name} <${email}> to an approved admin ` +
          `(was ${user.role}${user.is_approved ? "" : ", unapproved"}).`
      );
      return;
    }

    const providedPassword = process.env.SEED_ADMIN_PASSWORD;
    const password =
      providedPassword ?? randomBytes(18).toString("base64url");
    if (password.length < 6) {
      console.error("SEED_ADMIN_PASSWORD must be at least 6 characters.");
      process.exitCode = 1;
      return;
    }

    const passwordHash = await hash(password, 12);
    const created = await sql`
      insert into users (name, email, password, role, is_approved)
      values (${nameFromEmail(email)}, ${email}, ${passwordHash}, 'admin', true)
      returning id, name
    `;

    console.log(`Created admin ${created[0].name} <${email}>.`);
    if (!providedPassword) {
      console.log("");
      console.log("Generated password (shown once — store it now):");
      console.log(`  ${password}`);
      console.log("");
      console.log(
        "Set SEED_ADMIN_PASSWORD to choose your own instead of this one."
      );
    }
  } catch (error) {
    console.error("Error seeding admin:", error);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}

seedAdmin();
