/**
 * Postgres error helpers. Drizzle wraps driver errors (e.g. in
 * DrizzleQueryError), so the SQLSTATE code often lives on `cause`.
 */

/** True when the query failed on a unique constraint (SQLSTATE 23505). */
export function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

/**
 * Name of the violated unique constraint (e.g. `teachers_email_lower_idx`),
 * or undefined when it cannot be determined. Used to tell a duplicate name
 * apart from a duplicate email so the API can answer with the right message.
 */
export function uniqueViolationConstraint(error: unknown): string | undefined {
  const err = error as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  if (err?.code === "23505") return err.constraint;
  if (err?.cause?.code === "23505") return err.cause.constraint;
  return undefined;
}
