import { ApiError } from "@/lib/humanizeError";

function extractErrorMessage(body: unknown): string | null {
  if (!body || typeof body !== "object" || !("error" in body)) return null;
  const value = (body as { error?: unknown }).error;
  return typeof value === "string" && value.trim() ? value : null;
}

/**
 * Read a fetch Response as JSON without ever surfacing a confusing syntax
 * error. Next.js (and proxies) return plain text such as
 * "Internal Server Error" for some failures, which makes a bare
 * `response.json()` throw `Unexpected token 'I' ... is not valid JSON`.
 *
 * Non-2xx responses throw an {@link ApiError} carrying the server's
 * `{ error }` message when there is one, or a readable status-based message
 * when the body is not JSON.
 */
export async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();

  if (!text) {
    if (response.ok) return undefined as T;
    throw new ApiError(
      `Request failed (${response.status}). Please try again.`
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(
      response.ok
        ? "The server returned an unexpected response."
        : `Request failed (${response.status}). Please try again.`
    );
  }

  if (!response.ok) {
    throw new ApiError(
      extractErrorMessage(body) ??
        `Request failed (${response.status}). Please try again.`
    );
  }

  return body as T;
}
