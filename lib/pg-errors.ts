/**
 * Postgres error helpers. Drizzle wraps driver errors (e.g. in
 * DrizzleQueryError), so the SQLSTATE code often lives on `cause`.
 */
export function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}
