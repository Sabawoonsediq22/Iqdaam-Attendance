"use client";

import { useRef, useState } from "react";
import { generateReactHelpers } from "@uploadthing/react";
import { Button } from "@/components/ui/button";
import { FileText, ImagePlus, Loader2, X } from "lucide-react";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";

const { useUploadThing } = generateReactHelpers();

/** A pending attachment returned by the UploadThing uploader. */
export interface PendingAttachment {
  url: string;
  name: string;
  size?: number | null;
}

interface ExpenseAttachmentUploaderProps {
  /** Already-picked (uploaded) files for this form session. */
  attachments: PendingAttachment[];
  onAdd: (attachment: PendingAttachment) => void;
  onRemove: (index: number) => void;
  disabled?: boolean;
}

const MAX_FILES = 4;

/**
 * Picks image/PDF receipt files and uploads them to UploadThing through the
 * admin-gated `expenseReceiptUploader` route. The files land in storage
 * immediately; registering them against an expense happens on form submit
 * (the DB row is the source of truth, not the upload result).
 */
export function ExpenseAttachmentUploader({
  attachments,
  onAdd,
  onRemove,
  disabled,
}: ExpenseAttachmentUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const { startUpload, isUploading } = useUploadThing("expenseReceiptUploader");

  const remaining = MAX_FILES - attachments.length;

  const handlePick = async (files: FileList | null) => {
    if (!files || files.length === 0 || disabled) return;

    const picked = Array.from(files).slice(0, Math.max(0, remaining));
    if (picked.length === 0) {
      toast.error(`You can attach up to ${MAX_FILES} files per expense`);
      return;
    }

    setUploading(true);
    try {
      const results = await startUpload(picked);
      if (!results) return;

      let added = 0;
      for (const result of results) {
        if ("error" in result || !result.url) {
          console.error("Attachment upload failed:", result);
          continue;
        }
        onAdd({
          url: result.url,
          name: result.name ?? picked[added]?.name ?? "attachment",
          size: result.size ?? null,
        });
        added += 1;
      }
      if (added > 0) toast.success(`${added} file${added > 1 ? "s" : ""} uploaded`);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const busy = uploading || isUploading;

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
          Attach receipt ({attachments.length}/{MAX_FILES})
        </Button>
        <span className="text-xs text-muted-foreground">Image or PDF, up to 4MB</span>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf"
          multiple
          className="hidden"
          onChange={(e) => handlePick(e.target.files)}
        />
      </div>

      {attachments.length > 0 && (
        <ul className="space-y-1.5">
          {attachments.map((attachment, index) => (
            <li
              key={`${attachment.url}-${index}`}
              className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-3 py-1.5 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{attachment.name}</span>
              </span>
              <button
                type="button"
                aria-label={`Remove ${attachment.name}`}
                disabled={disabled}
                onClick={() => onRemove(index)}
                className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted-foreground/10 hover:text-destructive"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
