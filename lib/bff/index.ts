/**
 * Backend-for-Frontend (BFF) boundary.
 *
 * `student-portal` contains mobile/student-facing composition logic. Route
 * handlers under `app/api/student/*` should stay thin: authenticate the
 * request, parse input, call these functions, and map the result to HTTP.
 *
 * Core business rules, DB schema, and authorization primitives remain in
 * shared `lib/*` modules (e.g. `lib/student-auth.ts`, `lib/guard.ts`,
 * `lib/schema.ts`) so web and mobile surfaces do not duplicate domain logic.
 */
export {};
