import { describe, expect, it } from "vitest";
import { readJson } from "@/lib/read-json";
import { ApiError } from "@/lib/humanizeError";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("readJson", () => {
  it("parses a JSON success body", async () => {
    await expect(readJson<{ ok: boolean }>(jsonResponse({ ok: true }))).resolves.toEqual(
      { ok: true }
    );
  });

  it("surfaces the server's error message for a JSON error", async () => {
    const error = await readJson(
      jsonResponse({ error: "Database unavailable" }, 500)
    ).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as Error).message).toBe("Database unavailable");
  });

  it("turns a plain-text 500 into a readable error, not a JSON syntax error", async () => {
    const response = new Response("Internal Server Error", { status: 500 });
    const error = await readJson(response).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as Error).message).toBe(
      "Request failed (500). Please try again."
    );
    expect((error as Error).message).not.toContain("Unexpected token");
  });

  it("rejects an empty error response with the status", async () => {
    const response = new Response("", { status: 502 });
    await expect(readJson(response)).rejects.toThrow(
      "Request failed (502). Please try again."
    );
  });
});
