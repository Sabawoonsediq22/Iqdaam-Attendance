"use client";

import { BookOpen, Clock } from "lucide-react";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { ClassWithTeacher } from "@/lib/schema";

/** Only the fields the picker renders, so lighter class sources fit too. */
export type ClassPickerOption = Pick<
  ClassWithTeacher,
  "id" | "name" | "teacher" | "time" | "endTime"
>;

interface ClassPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classes: ClassPickerOption[];
  /** Called with the chosen class id; the dialog closes itself afterwards. */
  onSelect: (classId: string) => void;
  title?: string;
  description?: string;
}

/**
 * Searchable class picker used whenever a flow needs "which class?" before
 * navigating (dashboard Take Attendance, ⌘K action). It is a dialog/drawer via
 * ResponsiveDialog so it behaves like the rest of the app on mobile.
 */
export function ClassPickerDialog({
  open,
  onOpenChange,
  classes,
  onSelect,
  title = "Take attendance",
  description = "Pick the class you want to mark attendance for.",
}: ClassPickerDialogProps) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      contentClassName="sm:max-w-lg"
    >
      <Command className="rounded-lg border">
        <CommandInput placeholder="Search classes…" />
        <CommandList className="max-h-80">
          <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
            No classes found.
          </CommandEmpty>
          <CommandGroup>
            {classes.map((cls) => (
              <CommandItem
                key={cls.id}
                value={`${cls.name} ${cls.teacher} ${cls.time}`}
                onSelect={() => {
                  onSelect(cls.id);
                  onOpenChange(false);
                }}
                className="gap-3 p-3"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <BookOpen className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{cls.name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {cls.teacher}
                  </p>
                </div>
                <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                  <Clock className="h-3 w-3" aria-hidden />
                  {cls.time}
                  {cls.endTime ? ` – ${cls.endTime}` : ""}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </ResponsiveDialog>
  );
}
