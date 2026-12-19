"use client";

import type { Control } from "react-hook-form";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { SearchableSelect } from "@/components/searchable-select";
import { usePrograms } from "@/hooks/use-programs";
import type { InsertClass } from "@/lib/schema";

interface ProgramSelectFieldProps {
  control: Control<InsertClass>;
  /**
   * Show the "No program" option (value null). Used when editing legacy
   * classes that predate programs; new classes must pick a program.
   */
  allowNone?: boolean;
}

/**
 * Program picker for the create/edit class forms. Programs come from the
 * shared ["/api/programs"] cache. An undefined value renders the placeholder
 * ("Select a program"); null renders as "No program".
 */
export function ProgramSelectField({
  control,
  allowNone = false,
}: ProgramSelectFieldProps) {
  const { data: programs = [] } = usePrograms();

  return (
    <FormField
      control={control}
      name="programId"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Program *</FormLabel>
          <FormControl>
            <SearchableSelect
              value={field.value === undefined ? undefined : (field.value ?? "none")}
              onValueChange={(value) =>
                field.onChange(value === "none" ? null : value)
              }
              options={[
                ...(allowNone ? [{ value: "none", label: "No program" }] : []),
                ...programs.map((program) => ({
                  value: program.id,
                  label: program.name,
                })),
              ]}
              placeholder="Select a program"
              searchPlaceholder="Search programs..."
              emptyText="No program found."
              ariaLabel="Program"
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
