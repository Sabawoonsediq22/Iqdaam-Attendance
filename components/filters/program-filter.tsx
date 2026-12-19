"use client";

import { SearchableSelect } from "@/components/searchable-select";
import { usePrograms } from "@/hooks/use-programs";

interface ProgramFilterProps {
  value: string;
  onChange: (value: string) => void;
}

/**
 * Program dropdown for the classes filter bar.
 * Values: "all" (default), a program id, or "none" (uncategorized classes).
 */
export function ProgramFilter({ value, onChange }: ProgramFilterProps) {
  const { data: programs = [] } = usePrograms();

  return (
    <SearchableSelect
      value={value}
      onValueChange={onChange}
      options={[
        { value: "all", label: "All Programs" },
        ...programs.map((program) => ({ value: program.id, label: program.name })),
        { value: "none", label: "Uncategorized" },
      ]}
      placeholder="Program"
      searchPlaceholder="Search programs..."
      emptyText="No program found."
      ariaLabel="Filter by program"
      className="w-full sm:w-48"
    />
  );
}
