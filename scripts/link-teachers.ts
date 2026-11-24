import { config } from "dotenv";

config({ path: "./.env.local" });

import postgres from "postgres";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL environment variable is required");
}

/**
 * Backfill `users.teacher_id` for existing teacher accounts.
 *
 * Class scoping (lib/guard.ts) reads that link to decide which classes an
 * account may touch, so an account that predates the link would see nothing.
 * This pairs each unlinked teacher account with the roster record that has
 * the same email address — the same rule the app applies automatically on
 * registration and approval (lib/teacher-link.ts).
 *
 * Idempotent: it only ever fills NULL links, skips roster records already
 * held by another account, and can be re-run safely.
 *
 * Usage: npm run link:teachers
 */
async function linkTeachers() {
  console.log("Linking teacher accounts to roster records by email...");

  const sql = postgres(process.env.DATABASE_URL!, { onnotice: () => {} });

  try {
    const linked = await sql`
      update users u
         set teacher_id = t.id
        from teachers t
       where u.role = 'teacher'
         and u.teacher_id is null
         and t.email is not null
         and lower(t.email) = lower(u.email)
         and not exists (
               select 1 from users other
                where other.teacher_id = t.id
             )
      returning u.name, u.email
    `;

    for (const row of linked) {
      console.log(`  linked ${row.name} <${row.email}>`);
    }
    console.log(`Linked ${linked.count} account(s).`);

    const remaining = await sql`
      select count(*)::int as count
        from users
       where role = 'teacher'
         and teacher_id is null
    `;
    console.log(
      `${remaining[0].count} teacher account(s) still unlinked ` +
        `(no roster record with a matching email — link them from Staff).`
    );
  } catch (error) {
    console.error("Error linking teacher accounts:", error);
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}

linkTeachers();
