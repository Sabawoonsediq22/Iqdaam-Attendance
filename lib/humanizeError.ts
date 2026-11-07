/**
 * Error surfaced by an API call that already produced a human-readable
 * message (the `{ error: "..." }` body of a non-2xx response). Its message is
 * shown to the user verbatim — it is always more specific than any generic
 * fallback copy.
 */
export class ApiError extends Error {
  readonly isApiError = true;

  constructor(message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export function humanizeError(err: unknown): string {
  if (typeof err === "string") return "Something went wrong.";
  if (err instanceof Error) {
    // The server already said exactly what went wrong — never mask it.
    if (err instanceof ApiError) return err.message;
    if (err.message.includes("Failed to fetch")) {
      return "Unable to connect to the server. Please check your internet connection.";
    }
    if (err.message.toLowerCase().includes("delete")) {
      return "We couldn't delete this class. Please try again.";
    }
    if (err.message.toLowerCase().includes("update")) {
      return "Updating the class failed. Try again.";
    }
    if (err.message.toLowerCase().includes("create")) {
      return "Creating the class failed. Try again.";
    }
  }
  return "An unexpected error occurred. Please try again.";
}
