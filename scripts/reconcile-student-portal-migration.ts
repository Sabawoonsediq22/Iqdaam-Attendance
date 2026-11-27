/**
 * One-off forward-only repair for the student portal migrations.
 *
 * The live Supabase database already contains the staff OTP migration and
 * several earlier migrations under different hashes. Re-running those files
 * would fail, so this script:
 *
 *   1. applies only 0029/0030 (the genuinely missing student portal objects);
 *   2. marks already-applied migrations with their current local hashes;
 *   3. leaves all existing data and objects untouched.
 *
 * It is idempotent: once every journal hash is recorded, it does nothing.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { config } from "dotenv";
import { Pool } from "pg";

/** Migrations that are safe to execute because their objects are missing. */
const FORWARD_ONLY = new Set([
  "0029_student_portal_auth",
  "0030_student_portal_password_display",
]);

async function main() {
  config({ path: ".env.local" });
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");

  const journal = JSON.parse(
    readFileSync("drizzle/meta/_journal.json", "utf8")
  ) as { entries: { tag: string; when: number }[] };

  const local = journal.entries.map((entry) => {
    const sql = readFileSync(`drizzle/${entry.tag}.sql`, "utf8");
    return {
      tag: entry.tag,
      when: entry.when,
      hash: createHash("sha256").update(sql).digest("hex"),
    };
  });

  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const applied = await client.query<{ hash: string }>(
      "select hash from drizzle.__drizzle_migrations"
    );
    const appliedHashes = new Set(applied.rows.map((row) => row.hash));

    for (const migration of local) {
      if (appliedHashes.has(migration.hash)) {
        console.log(`${migration.tag}: already recorded`);
        continue;
      }

      if (FORWARD_ONLY.has(migration.tag)) {
        const statements = readFileSync(`drizzle/${migration.tag}.sql`, "utf8")
          .split("--> statement-breakpoint")
          .map((statement) => statement.trim())
          .filter(Boolean);

        for (const statement of statements) {
          await client.query(statement);
        }
        await client.query(
          "insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)",
          [migration.hash, migration.when]
        );
        appliedHashes.add(migration.hash);
        console.log(`${migration.tag}: applied forward-only`);
        continue;
      }

      // Schema change is already present under an older hash: only fix tracking.
      const sameTime = await client.query<{ id: number }>(
        "select id from drizzle.__drizzle_migrations where created_at = $1 order by id limit 1",
        [migration.when]
      );

      if (sameTime.rowCount) {
        await client.query(
          "update drizzle.__drizzle_migrations set hash = $1 where id = $2",
          [migration.hash, sameTime.rows[0].id]
        );
        console.log(`${migration.tag}: updated existing tracking row #${sameTime.rows[0].id}`);
      } else {
        await client.query(
          "insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)",
          [migration.hash, migration.when]
        );
        console.log(`${migration.tag}: inserted tracking row`);
      }
      appliedHashes.add(migration.hash);
    }

    await client.query("COMMIT");
    console.log("All local migrations are now recorded as applied.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
