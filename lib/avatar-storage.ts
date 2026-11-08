/**
 * Server-side UploadThing cleanup for profile photos.
 *
 * Rows keep the public photo URL; when the row goes away the stored file must
 * go too, or UploadThing accumulates orphans forever. Failures are logged and
 * never block the record deletion — a missing file is preferable to a delete
 * that half-completes.
 */

import { UTApi } from "uploadthing/server";

/**
 * The UploadThing file key inside a stored photo URL, or null when there's
 * nothing to delete (null/empty-string rows from older forms, blank segments,
 * or a URL without a path).
 *
 * Handles `https://utfs.io/f/<key>` plus any `?query` / `#hash` suffix.
 */
export function avatarFileKeyFromUrl(
  url: string | null | undefined
): string | null {
  if (!url) return null;

  const path = url.split(/[?#]/)[0];
  const key = path.split("/").pop()?.trim();
  return key ? key : null;
}

/**
 * Best-effort deletion of a stored photo file. Call it after the database
 * row is gone, so an UploadThing hiccup can never leave a half-deleted
 * record behind.
 */
export async function deleteAvatarFromStorage(
  url: string | null | undefined
): Promise<void> {
  const fileKey = avatarFileKeyFromUrl(url);
  if (!fileKey) return;

  try {
    const utapi = new UTApi();
    await utapi.deleteFiles([fileKey]);
    console.log(`Deleted avatar file from UploadThing: ${fileKey}`);
  } catch (error) {
    console.error("Failed to delete avatar from UploadThing:", error);
  }
}
