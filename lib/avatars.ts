/**
 * Profile-photo helpers shared by the teacher form and the teacher profile
 * page. Photos are stored on UploadThing; the row keeps the public URL and
 * NULL means "no photo" (the UI falls back to initials).
 */

import { ApiError } from "@/lib/humanizeError";

/** Uploads a picked/cropped image and returns its public URL. */
export async function uploadAvatarFile(file: File): Promise<string> {
  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch("/api/upload-avatar", {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    // ApiError so humanizeError shows the API's message verbatim instead of
    // a generic fallback.
    throw new ApiError(error?.error || "Failed to upload photo");
  }

  const data = await response.json();
  return data.url as string;
}

/**
 * Best-effort cleanup of a photo that was replaced or removed, so UploadThing
 * doesn't accumulate orphans. Failures are logged and never block the save.
 */
export async function deleteAvatarByUrl(
  url: string | null | undefined
): Promise<void> {
  if (!url) return;
  try {
    const fileKey = url.split("/").pop()?.split("?")[0];
    if (!fileKey) return;
    await fetch("/api/delete-avatar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileKey }),
    });
  } catch (error) {
    console.error("Failed to delete old avatar:", error);
  }
}
