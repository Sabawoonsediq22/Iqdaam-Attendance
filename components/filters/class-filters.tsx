"use client";

import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "./search-input";
import { HourFilter } from "./hour-filter";
import { MonthFilter } from "./month-filter";
import { ActiveFilterChips } from "./active-filter-chips";
import type { Class } from "@/lib/schema";
import { DialogFooter } from "@/components/ui/dialog";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { InsertClass } from "@/lib/schema";
import { BookOpen, Loader2, Paintbrush } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { humanizeError } from "@/lib/humanizeError";
import { ClassTimeFields } from "@/components/class-time-fields";
import { ClassNameField } from "@/components/class-name-field";
import { ProgramSelectField } from "@/components/program-select-field";
import { TeacherSelectField } from "@/components/teacher-select-field";
import { useClassPromotions } from "@/hooks/use-class-promotions";
import { buildClassFormSchema } from "@/lib/class-form-schema";
import { isInPromotionSeries } from "@/lib/class-promotion-rules";
import { ProgramFilter } from "./program-filter";

// Types for filtering
interface ClassFilters {
  search: string;
  hour: string;
  month: string;
  program: string;
}

interface ClassFiltersProps {
  filters: ClassFilters;
  onFiltersChange: (filters: ClassFilters) => void;
  classes: Class[] | undefined;
}

export function AddClassFormContent({
  onSuccess,
  open,
  onOpenChange,
}: {
  onSuccess: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const queryClient = useQueryClient();

  const { data: promotionSeries } = useClassPromotions();
  const series = useMemo(
    () => promotionSeries?.steps ?? [],
    [promotionSeries]
  );
  const formSchema = useMemo(() => buildClassFormSchema(series), [series]);

  const form = useForm<InsertClass>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      // Picked from the teacher roster; the display name is derived
      // server-side from this record.
      teacherId: "",
      time: "",
      endTime: "",
      startDate: "",
      endDate: "",
      description: "",
      fee: "0",
      programId: undefined,
    },
  });

  // Classes in the promotion series are month-scoped, so their end date is
  // required. The rule only applies while the typed name matches a step.
  const endDateRequired = isInPromotionSeries(
    form.watch("name") ?? "",
    series
  );

  const onSubmit = async (data: InsertClass) => {
    // Every new class must belong to a program — this is the whole point
    // of the program hierarchy, so enforce it before hitting the API.
    if (!data.programId) {
      form.setError("programId", {
        message: "Please select a program",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const submitData = {
        ...data,
        startDate: new Date(data.startDate),
        endDate: data.endDate ? new Date(data.endDate) : undefined,
        // Store NULL when no end time was chosen (column is nullable).
        endTime: data.endTime ? data.endTime : null,
      };
      const response = await fetch("/api/classes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(submitData),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to create class");
      }

      // Invalidate the cache to refetch classes
      queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
      // Program class counts changed
      queryClient.invalidateQueries({ queryKey: ["/api/programs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success("Class created successfully");

      form.reset();
      onOpenChange(false);
      onSuccess();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        <span className="flex items-center gap-2">
          <span
            aria-hidden
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
          >
            <BookOpen className="h-4 w-4" />
          </span>
          <span>Create Class</span>
        </span>
      }
      description="Enter class details such as name, teacher, schedule, and dates."
      contentClassName="sm:max-w-xl"
    >
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="rounded-lg border bg-muted/30 p-4">
            <div className="space-y-4">
              <ClassNameField control={form.control} />

              {/* New classes must belong to a program (required) */}
              <ProgramSelectField control={form.control} />

              {/* Teachers are picked from registered records instead of
                  free-typed, so names stay consistent across classes */}
              <TeacherSelectField control={form.control} />

              {/* Start Time / End Time + duration */}
              <ClassTimeFields />

              <div className="flex flex-col gap-4 sm:flex-row">
                <FormField
                  control={form.control}
                  name="startDate"
                  render={({ field }) => (
                    <FormItem className="flex-1">
                      <FormLabel>Start Date *</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="endDate"
                  render={({ field }) => (
                    <FormItem className="flex-1">
                      <FormLabel>
                        End Date {endDateRequired ? "*" : "(Optional)"}
                      </FormLabel>
                      <FormControl>
                        <Input
                          type="date"
                          {...field}
                          value={field.value || ""}
                        />
                      </FormControl>
                      {endDateRequired && (
                        <p className="text-xs text-muted-foreground">
                          Required for classes in the promotion series.
                        </p>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="fee"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Class Fee *</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        {...field}
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Enter class description (optional)"
                        rows={3}
                        {...field}
                        value={field.value || ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </div>

          <DialogFooter className="border-t pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto"
            >
              {isSubmitting && <Loader2 className="animate-spin" />}
              {isSubmitting ? "Creating..." : "Create Class"}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </ResponsiveDialog>
  );
}

export function ClassFilters({
  filters,
  onFiltersChange,
  classes,
}: ClassFiltersProps) {
  const updateFilter = useCallback(
    (key: keyof ClassFilters, value: string) => {
      onFiltersChange({ ...filters, [key]: value });
    },
    [filters, onFiltersChange]
  );

  const clearAllFilters = useCallback(() => {
    onFiltersChange({
      search: "",
      hour: "all",
      month: "all",
      program: "all",
    });
  }, [onFiltersChange]);

  const removeFilter = useCallback(
    (filterKey: keyof ClassFilters) => {
      const defaultValues: Record<keyof ClassFilters, string> = {
        search: "",
        hour: "all",
        month: "all",
        program: "all",
      };
      updateFilter(filterKey, defaultValues[filterKey]);
    },
    [updateFilter]
  );

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4">
        <SearchInput
          value={filters.search}
          onChange={(value) => updateFilter("search", value)}
          placeholder="Search by class or teacher"
        />

        <div className="flex items-center gap-2">
          <ProgramFilter
            value={filters.program}
            onChange={(value) => updateFilter("program", value)}
          />

          <HourFilter
            value={filters.hour}
            onChange={(value) => updateFilter("hour", value)}
            classes={classes}
          />

          <MonthFilter
            value={filters.month}
            onChange={(value) => updateFilter("month", value)}
          />

          <Button
            variant="ghost"
            size="sm"
            onClick={clearAllFilters}
            className="text-muted-foreground hover:text-foreground"
          >
            <Paintbrush />
            <span className="hidden sm:block">Clear All</span>
          </Button>
        </div>
      </div>

      {/* Active Filter Chips */}
      <ActiveFilterChips
        filters={filters}
        onRemoveFilter={removeFilter}
        onClearAll={clearAllFilters}
      />
    </div>
  );
}
