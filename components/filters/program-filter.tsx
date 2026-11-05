"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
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
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full sm:w-48" aria-label="Filter by program">
        <SelectValue placeholder="Program" />
      </SelectTrigger>
      <SelectContent>
        <ScrollArea className="h-48">
          <SelectItem value="all">All Programs</SelectItem>
          {programs.map((program) => (
            <SelectItem key={program.id} value={program.id}>
              {program.name}
            </SelectItem>
          ))}
          <SelectItem value="none">Uncategorized</SelectItem>
        </ScrollArea>
      </SelectContent>
    </Select>
  );
}
