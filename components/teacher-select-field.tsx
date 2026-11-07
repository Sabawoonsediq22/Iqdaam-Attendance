"use client";

import { useState } from "react";
import type { Control } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { Check, ChevronsUpDown, Loader2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTeachers, type TeacherWithCount } from "@/hooks/use-teachers";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import type { InsertClass, Teacher } from "@/lib/schema";

interface TeacherSelectFieldProps {
  control: Control<InsertClass>;
  /**
   * Free-text teacher name of a class that predates teacher records. Shown
   * as a hint until the admin links the class to a real teacher.
   */
  legacyName?: string;
}

/** Secondary line for a teacher row: specialization • phone • email. */
function teacherDetails(teacher: TeacherWithCount) {
  return [teacher.specialization, teacher.phone, teacher.email]
    .filter(Boolean)
    .join(" • ");
}

/**
 * Searchable teacher picker for the create/edit class forms. Desktop renders
 * a Popover + Command, mobile renders a Drawer (same behaviour as the
 * attendance class selector). Inactive teachers are hidden from new choices
 * but stay selectable when they are already assigned to the class, and an
 * unknown name can be registered on the spot without leaving the form.
 */
export function TeacherSelectField({
  control,
  legacyName,
}: TeacherSelectFieldProps) {
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const queryClient = useQueryClient();

  const {
    data: teachers = [],
    isLoading,
    isError,
    refetch,
  } = useTeachers();

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) setQuery("");
  };

  const handleCreate = async (
    field: { onChange: (value: string) => void },
    name: string
  ) => {
    if (name.length < 2 || isCreating) return;
    setIsCreating(true);
    try {
      const response = await fetch("/api/teachers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new ApiError(body?.error || "Failed to create teacher");
      }

      const created: Teacher = await response.json();
      await queryClient.invalidateQueries({ queryKey: ["/api/teachers"] });

      field.onChange(created.id);
      handleOpenChange(false);
      toast.success(`Teacher "${created.name}" added`);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <FormField
      control={control}
      name="teacherId"
      render={({ field }) => {
        const selectedId =
          typeof field.value === "string" && field.value ? field.value : undefined;
        const selected = teachers.find((teacher) => teacher.id === selectedId);

        // Inactive teachers stay visible only when already assigned here.
        const selectable = teachers.filter(
          (teacher) => teacher.isActive || teacher.id === selectedId
        );

        const normalizedQuery = query.trim().toLowerCase();
        const filtered = normalizedQuery
          ? selectable.filter((teacher) =>
              `${teacher.name} ${teacherDetails(teacher)}`
                .toLowerCase()
                .includes(normalizedQuery)
            )
          : selectable;

        // Only offer quick-create when the search matches nobody, so an
        // existing teacher is always picked instead of duplicated.
        const canCreate =
          !isLoading &&
          !isError &&
          query.trim().length >= 2 &&
          filtered.length === 0;

        const triggerContent = selected ? (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{selected.name}</span>
            {!selected.isActive && (
              <Badge variant="outline" className="shrink-0 text-muted-foreground">
                Inactive
              </Badge>
            )}
          </span>
        ) : (
          <span className="truncate text-muted-foreground">
            {legacyName
              ? `Select a teacher (currently "${legacyName}")`
              : "Select a teacher"}
          </span>
        );

        const picker = (
          <Command shouldFilter={false} className="rounded-lg">
            <CommandInput
              placeholder="Search teachers..."
              className="h-11 border-0 shadow-none focus:ring-0"
              value={query}
              onValueChange={setQuery}
            />
            <CommandList className={cn(isMobile ? "max-h-[60vh]" : "max-h-64")}>
              {isLoading && (
                <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Loading teachers...
                </div>
              )}

              {!isLoading && isError && (
                <div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-muted-foreground">
                  <p>Couldn&apos;t load teachers.</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => refetch()}
                  >
                    Retry
                  </Button>
                </div>
              )}

              {!isLoading &&
                !isError &&
                filtered.length === 0 &&
                !canCreate && (
                  <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
                    {teachers.length === 0
                      ? "No teachers registered yet."
                      : "No teacher matches your search."}
                  </CommandEmpty>
                )}

              {!isLoading && !isError && filtered.length > 0 && (
                <CommandGroup className="p-2">
                  {filtered.map((teacher) => {
                    const details = teacherDetails(teacher);
                    return (
                      <CommandItem
                        key={teacher.id}
                        value={`${teacher.name} ${details}`}
                        onSelect={() => {
                          field.onChange(teacher.id);
                          handleOpenChange(false);
                        }}
                        className="flex cursor-pointer items-start gap-3 rounded-md p-3 transition-colors hover:bg-muted/50"
                      >
                        <Check
                          className={cn(
                            "mt-0.5 h-4 w-4 shrink-0",
                            selectedId === teacher.id
                              ? "opacity-100"
                              : "opacity-0"
                          )}
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-semibold text-foreground">
                              {teacher.name}
                            </span>
                            {!teacher.isActive && (
                              <Badge
                                variant="outline"
                                className="shrink-0 text-muted-foreground"
                              >
                                Inactive
                              </Badge>
                            )}
                          </div>
                          {details && (
                            <p className="truncate text-xs text-muted-foreground">
                              {details}
                            </p>
                          )}
                        </div>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              )}

              {canCreate && (
                <CommandGroup className="border-t p-2">
                  <CommandItem
                    value={`create-${query.trim().toLowerCase()}`}
                    onSelect={() =>
                      handleCreate(field, query.trim())
                    }
                    disabled={isCreating}
                    className="flex cursor-pointer items-center gap-3 rounded-md p-3 transition-colors hover:bg-muted/50"
                  >
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center text-primary">
                      {isCreating ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      ) : (
                        <Plus className="h-4 w-4" aria-hidden />
                      )}
                    </span>
                    <span className="truncate text-sm">
                      Add{" "}
                      <span className="font-semibold text-foreground">
                        &ldquo;{query.trim()}&rdquo;
                      </span>{" "}
                      as a new teacher
                    </span>
                  </CommandItem>
                </CommandGroup>
              )}
            </CommandList>

            {selectable.length < teachers.length && (
              <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                Inactive teachers are hidden.
              </p>
            )}
          </Command>
        );

        return (
          <FormItem>
            <FormLabel>Teacher *</FormLabel>

            {isMobile ? (
              <Drawer open={open} onOpenChange={handleOpenChange}>
                <DrawerTrigger asChild>
                  <FormControl>
                    <Button
                      variant="outline"
                      role="combobox"
                      aria-expanded={open}
                      aria-label="Select teacher"
                      className="w-full justify-between"
                    >
                      {triggerContent}
                      <ChevronsUpDown
                        className="ml-2 h-4 w-4 shrink-0 opacity-50"
                        aria-hidden
                      />
                    </Button>
                  </FormControl>
                </DrawerTrigger>
                <DrawerContent className="max-h-[85vh]">
                  <DrawerHeader>
                    <DrawerTitle>Select a Teacher</DrawerTitle>
                  </DrawerHeader>
                  <div className="px-4 pb-4">{picker}</div>
                </DrawerContent>
              </Drawer>
            ) : (
              <Popover open={open} onOpenChange={handleOpenChange}>
                <PopoverTrigger asChild>
                  <FormControl>
                    <Button
                      variant="outline"
                      role="combobox"
                      aria-expanded={open}
                      aria-label="Select teacher"
                      className="w-full justify-between"
                    >
                      {triggerContent}
                      <ChevronsUpDown
                        className="ml-2 h-4 w-4 shrink-0 opacity-50"
                        aria-hidden
                      />
                    </Button>
                  </FormControl>
                </PopoverTrigger>
                <PopoverContent className="w-full p-0" align="start">
                  {picker}
                </PopoverContent>
              </Popover>
            )}

            <FormMessage />
            {!selected && legacyName && (
              <p className="text-xs text-muted-foreground">
                This class isn&apos;t linked to a teacher record yet — pick the
                matching teacher to link it.
              </p>
            )}
          </FormItem>
        );
      }}
    />
  );
}
