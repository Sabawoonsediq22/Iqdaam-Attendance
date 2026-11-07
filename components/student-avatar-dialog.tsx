"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ImageUploader from "@/components/ImageUploader";
import type { Student } from "@/lib/schema";
import { deleteAvatarByUrl, uploadAvatarFile } from "@/lib/avatars";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import { Camera, Loader2 } from "lucide-react";

/**
 * Standalone "change profile photo" dialog for the student profile page, so
 * the avatar can be updated without opening the full edit form. Pick or
 * capture the photo here; it is uploaded only when the user saves, and the
 * replaced file is cleaned up afterwards (best-effort).
 *
 * Clearing the photo (Remove Image) stores NULL, which makes the UI fall back
 * to the gender-based default image again.
 */
export function StudentAvatarDialog({
  student,
  open,
  onOpenChange,
}: {
  student: Student;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [touched, setTouched] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const queryClient = useQueryClient();

  const reset = () => {
    setFile(null);
    setTouched(false);
    setIsSaving(false);
  };

  const handleClose = (value: boolean) => {
    onOpenChange(value);
    if (!value) reset();
  };

  const handleSave = async () => {
    if (!touched) return;
    setIsSaving(true);
    try {
      let avatarUrl: string | null = null;
      if (file) avatarUrl = await uploadAvatarFile(file);

      const response = await fetch(`/api/students/${student.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatar: avatarUrl }),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        // Keep the server's exact wording for the toast.
        throw new ApiError(body?.error || "Failed to update photo");
      }

      // The record now points at the new photo (or none) — remove the old one.
      if (student.avatar) await deleteAvatarByUrl(student.avatar);

      queryClient.invalidateQueries({ queryKey: ["/api/students"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });
      toast.success("Profile photo updated");
      handleClose(false);
    } catch (error) {
      toast.error(humanizeError(error));
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
            >
              <Camera className="h-4 w-4" />
            </span>
            <span>Profile Photo</span>
          </DialogTitle>
          <DialogDescription>
            Upload a photo from your device or take one with the camera.
          </DialogDescription>
        </DialogHeader>

        <ImageUploader
          mode="deferred"
          subject="student"
          initialPreview={student.avatar ?? ""}
          onCrop={(picked) => {
            setFile(picked);
            setTouched(true);
          }}
        />

        <DialogFooter className="border-t pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleClose(false)}
            disabled={isSaving}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={!touched || isSaving}
            className="w-full sm:w-auto"
          >
            {isSaving && <Loader2 className="animate-spin" />}
            {isSaving ? "Saving..." : "Save Photo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default StudentAvatarDialog;
