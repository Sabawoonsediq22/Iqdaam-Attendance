"use client";

import { useId, useMemo } from "react";
import type { Control } from "react-hook-form";
import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useClassPromotions } from "@/hooks/use-class-promotions";
import { buildClassNameSuggestions } from "@/lib/class-names";
import type { InsertClass } from "@/lib/schema";

interface ClassNameFieldProps {
  control: Control<InsertClass>;
}

/**
 * Free-text class name input with a <datalist> of suggestions.
 *
 * The only suggestions are the names in the admin-configured promotion series
 * — no skill classes and no previously used class names. Typing a custom name
 * (e.g. "English Level 1") is still fully allowed; the list is convenience
 * only.
 */
export function ClassNameField({ control }: ClassNameFieldProps) {
  const listId = useId();

  const { data: promotionSeries } = useClassPromotions();

  const suggestions = useMemo(
    () => buildClassNameSuggestions(promotionSeries?.steps),
    [promotionSeries?.steps]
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
