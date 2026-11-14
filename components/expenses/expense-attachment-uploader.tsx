"use client";

import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { FileText, ImagePlus, Loader2, X } from "lucide-react";

/** UploadThing plan limit enforced per file (mirrors the API route). */
const MAX_FILE_MB = 4;
const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
const MAX_FILES = 4;

interface ExpenseAttachmentUploaderProps {
  /** Files picked in this form session — NOT yet uploaded anywhere. */
  files: File[];
  onAdd: (files: File[]) => void;
  onRemove: (index: number) => void;
  disabled?: boolean;
  /**
   * True while the parent is uploading these files as part of form submit.
   * Rows flip to a busy state and the picker locks until it finishes.
   */
  uploading?: boolean;
}

/**
 * Receipt file picker for the expense form. Picking a file only STAGES it:
 * nothing is uploaded or registered here. The form dialog uploads the
 * staged files to UploadThing and registers them against the expense when
 * the user clicks "Record Expense" / "Save Changes", so an abandoned form
 * never leaves orphaned uploads behind.
 */
export function ExpenseAttachmentUploader({
  files,
  onAdd,
  onRemove,
  disabled,
  uploading,
}: ExpenseAttachmentUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const remaining = MAX_FILES - files.length;

  const handlePick = (list: FileList | null) => {
    if (!list || list.length === 0 || disabled || uploading) return;

    let picked = Array.from(list).slice(0, Math.max(0, remaining));
    if (picked.length === 0) {
      toast.error(`You can attach up to ${MAX_FILES} files per expense`);
      return;
    }

    const oversize = picked.filter((file) => file.size > MAX_FILE_BYTES);
    if (oversize.length > 0) {
      toast.error(
        `${oversize[0].name} is larger than ${MAX_FILE_MB}MB` +
          (oversize.length > 1 ? ` (+${oversize.length - 1} more)` : "")
      );
      picked = picked.filter((file) => file.size <= MAX_FILE_BYTES);
    }

    if (picked.length > 0) onAdd(picked);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const busy = Boolean(uploading);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || busy || remaining <= 0}
          onClick={() => fileInputRef.current?.click()}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ImagePlus className="h-4 w-4" />
          )}
          Attach receipt ({files.length}/{MAX_FILES})
        </Button>
        <span className="text-xs text-muted-foreground">
          Image or PDF, up to {MAX_FILE_MB}MB
        </span>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf"
          multiple
          className="hidden"
          onChange={(e) => handlePick(e.target.files)}
        />
      </div>

      {files.length > 0 && (
        <ul className="space-y-1.5">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${index}`}
              className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-1.5 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                {busy ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
                ) : (
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate">{file.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {Math.round(file.size / 1024)} KB
                </span>
              </span>
              {busy ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  Uploading…
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  disabled={disabled}
                  onClick={() => onRemove(index)}
                  className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted-foreground/10 hover:text-destructive"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
