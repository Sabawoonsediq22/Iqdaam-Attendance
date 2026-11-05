"use client";

import type { Control } from "react-hook-form";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
            <Select
              value={
                field.value === undefined ? undefined : (field.value ?? "none")
              }
              onValueChange={(value) =>
                field.onChange(value === "none" ? null : value)
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select a program" />
              </SelectTrigger>
              <SelectContent>
                {allowNone && (
                  <SelectItem value="none">No program</SelectItem>
                )}
                {programs.map((program) => (
                  <SelectItem key={program.id} value={program.id}>
                    {program.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
