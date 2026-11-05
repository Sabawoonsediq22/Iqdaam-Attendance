"use client";

import { useId, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Control } from "react-hook-form";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { buildClassNameSuggestions } from "@/lib/class-names";
import type { Class, InsertClass } from "@/lib/schema";

interface ClassNameFieldProps {
  control: Control<InsertClass>;
}

/**
 * Free-text class name input with a <datalist> of suggestions: the built-in
 * academic/skill series plus every class name already used in the system.
 * Typing a custom name (e.g. "English Level 1") is fully allowed — the
 * suggestions are convenience only.
 */
export function ClassNameField({ control }: ClassNameFieldProps) {
  const listId = useId();

  const { data: existingClasses = [] } = useQuery<Class[]>({
    queryKey: ["/api/classes"],
    queryFn: async () => {
      const res = await fetch("/api/classes", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch classes");
      return res.json();
    },
    // Suggestions are a nicety: never surface errors or refetch churn here.
    staleTime: 60_000,
    retry: false,
  });

  const suggestions = useMemo(
    () => buildClassNameSuggestions(existingClasses.map((cls) => cls.name)),
    [existingClasses]
  );

  return (
    <FormField
      control={control}
      name="name"
      render={({ field }) => (
        <FormItem>
          <FormLabel>Class Name *</FormLabel>
          <FormControl>
            <Input
              list={listId}
              placeholder="e.g., English Level 1"
              autoComplete="off"
              {...field}
            />
          </FormControl>
          <datalist id={listId}>
            {suggestions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}
