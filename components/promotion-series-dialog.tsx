"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Reorder, useDragControls } from "framer-motion";
import {
  GripVertical,
  ListOrdered,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { useClassPromotions } from "@/hooks/use-class-promotions";
import { ApiError, humanizeError } from "@/lib/humanizeError";

/** Editor row: a stable id keeps drag identity while the name is edited. */
interface StepRow {
  id: string;
  name: string;
}

interface StepRowItemProps {
  step: StepRow;
  index: number;
  isSaving: boolean;
  canRemove: boolean;
  onNameChange: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  onMove: (index: number, direction: -1 | 1) => void;
}

/** One draggable row. Dragging starts only from the grip handle so the name
 *  input keeps normal text selection, and the handle also reorders with the
 *  arrow keys for keyboard users. */
function StepRowItem({
  step,
  index,
  isSaving,
  canRemove,
  onNameChange,
  onRemove,
  onMove,
}: StepRowItemProps) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      value={step.id}
      dragListener={false}
      dragControls={dragControls}
      className="flex items-center gap-2 bg-background"
    >
      <button
        type="button"
        aria-label={`Reorder ${step.name || "step"}: drag, or press the up and down arrow keys`}
        onPointerDown={(event) => {
          if (!isSaving) dragControls.start(event);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp") {
            event.preventDefault();
            onMove(index, -1);
          } else if (event.key === "ArrowDown") {
            event.preventDefault();
            onMove(index, 1);
          }
        }}
        disabled={isSaving}
        className="flex h-8 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 active:cursor-grabbing"
      >
        <GripVertical className="h-4 w-4" />
      </button>

      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold text-muted-foreground">
        {index + 1}
      </span>

      <Input
        value={step.name}
        onChange={(event) => onNameChange(step.id, event.target.value)}
        placeholder={index === 0 ? "e.g. Step 1" : "e.g. Step 2"}
        aria-label={`Promotion step ${index + 1}`}
        disabled={isSaving}
      />

      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`Remove ${step.name || "step"}`}
        onClick={() => onRemove(step.id)}
        disabled={!canRemove || isSaving}
        className="shrink-0 text-muted-foreground hover:text-destructive"
      >
        <Trash2 />
      </Button>
    </Reorder.Item>
  );
}

interface PromotionSeriesDialogProps {
  /** Controlled open state. Omit to let the dialog manage its own trigger. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Admin editor for the monthly class promotion series.
 *
 * The order is significant: on the 1st of each month every class whose name is
 * in the list moves to the next name. The final class is the top of the
 * ladder and stays put; classes outside the list are never touched. There is
 * no built-in series — until one is saved, nothing is promoted.
 */
export function PromotionSeriesDialog({
  open: controlledOpen,
  onOpenChange,
}: PromotionSeriesDialogProps = {}) {
  const queryClient = useQueryClient();
  const { data, isLoading, isError } = useClassPromotions();
  const [internalOpen, setInternalOpen] = useState(false);
  const [steps, setSteps] = useState<StepRow[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  // Seed once per open. A background refetch (e.g. on window focus) must not
  // overwrite edits the admin has not saved yet.
  const seededRef = useRef(false);
  // Stable row ids without relying on crypto.randomUUID(), which needs a
  // secure context and so is unavailable when the dev server is opened over
  // the LAN.
  const nextIdRef = useRef(0);

  const open = controlledOpen ?? internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;
  const hasSeries = (data?.steps.length ?? 0) > 0;

  useEffect(() => {
    if (!open) {
      seededRef.current = false;
      return;
    }
    if (seededRef.current || !data) return;
    seededRef.current = true;
    setSteps(
      (data.steps.length > 0 ? data.steps : [""]).map((name) => ({
        id: `step-${nextIdRef.current++}`,
        name,
      }))
    );
  }, [open, data]);

  const updateStepName = (id: string, name: string) => {
    setSteps((previous) =>
      previous.map((step) => (step.id === id ? { ...step, name } : step))
    );
  };

  const addStep = () => {
    setSteps((previous) => [
      ...previous,
      { id: `step-${nextIdRef.current++}`, name: "" },
    ]);
  };

  const removeStep = (id: string) => {
    setSteps((previous) => previous.filter((step) => step.id !== id));
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    setSteps((previous) => {
      const target = index + direction;
      if (target < 0 || target >= previous.length) return previous;
      const next = [...previous];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  // Reorder reports the new list of ids; rebuild the rows in that order.
  const handleReorder = (nextIds: string[]) => {
    setSteps((previous) => {
      const byId = new Map(previous.map((step) => [step.id, step]));
      return nextIds
        .map((id) => byId.get(id))
        .filter((step): step is StepRow => Boolean(step));
    });
  };

  const handleSave = async () => {
    const cleaned = steps.map((step) => step.name.trim()).filter(Boolean);

    if (cleaned.length === 0) {
      toast.error("Add at least one class to the series");
      return;
    }

    const seen = new Set<string>();
    for (const name of cleaned) {
      const key = name.toLowerCase();
      if (seen.has(key)) {
        toast.error(`"${name}" appears more than once`);
        return;
      }
      seen.add(key);
    }

    setIsSaving(true);
    try {
      const response = await fetch("/api/class-promotions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ steps: cleaned }),
      });

      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new ApiError(
          body?.error || "Failed to save the promotion series"
        );
      }

      queryClient.setQueryData(["/api/class-promotions"], body);
      toast.success("Promotion series saved");
      setOpen(false);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="outline" className="w-full sm:w-auto">
          <ListOrdered />
          {isLoading || hasSeries
            ? "Promotion series"
            : "Set up promotion series"}
        </Button>
      }
      title={
        <span className="flex items-center gap-2">
          <span
            aria-hidden
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
          >
            <ListOrdered className="h-4 w-4" />
          </span>
          <span>Class promotion series</span>
        </span>
      }
      description="Classes move up one step on the 1st of each month."
      contentClassName="sm:max-w-xl"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={isSaving}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={isSaving || isLoading || isError || !data}
            className="w-full sm:w-auto"
          >
            {isSaving && <Loader2 className="animate-spin" />}
            {isSaving ? "Saving..." : "Save series"}
          </Button>
        </>
      }
    >
      {isLoading ? (
        <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading series...
        </div>
      ) : isError ? (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          Could not load the promotion series. Please refresh and try again.
        </p>
      ) : (
        <div className="space-y-3">
          {!hasSeries && (
            <p className="rounded-md bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
              No series set up yet. Add the classes in the order they should
              move up. Classes that are not in this list are never promoted.
            </p>
          )}

          <p className="text-xs text-muted-foreground">
            Drag the handle to reorder. Classes in the series must have an end
            date.
          </p>

          <Reorder.Group
            axis="y"
            values={steps.map((step) => step.id)}
            onReorder={handleReorder}
            className="space-y-2"
          >
            {steps.map((step, index) => (
              <StepRowItem
                key={step.id}
                step={step}
                index={index}
                isSaving={isSaving}
                canRemove={steps.length > 1}
                onNameChange={updateStepName}
                onRemove={removeStep}
                onMove={moveStep}
              />
            ))}
          </Reorder.Group>

          <Button
            type="button"
            variant="outline"
            onClick={addStep}
            disabled={isSaving}
            className="w-full"
          >
            <Plus />
            Add class
          </Button>
        </div>
      )}
    </ResponsiveDialog>
  );
}
