"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Loader } from "@/components/loader";
import { EmptyState } from "@/components/empty-state";
import { useExpenseCategories } from "@/hooks/use-expense-categories";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import { Check, Pencil, Plus, Tags, Trash2, X } from "lucide-react";

interface CategoryManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Creates, renames, activates, and deactivates expense categories, and
 * deletes a category only when no expense references it (the API enforces
 * this — unused categories only). Opened from the Expenses page toolbar.
 */
export function CategoryManagerDialog({
  open,
  onOpenChange,
}: CategoryManagerDialogProps) {
  const { data: categories = [], isLoading } = useExpenseCategories(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const invalidateCategories = () => {
    // Prefix key matches both the "all" and the activeOnly cache entries.
    queryClient.invalidateQueries({ queryKey: ["/api/expense-categories"] });
  };

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/expense-categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create category");
      setNewName("");
      toast.success("Category added");
      invalidateCategories();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (id: string, isActive: boolean) => {
    setSavingId(id);
    try {
      const res = await fetch(`/api/expense-categories/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update category");
      toast.success(isActive ? "Category activated" : "Category deactivated");
      invalidateCategories();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSavingId(null);
    }
  };

  const handleRename = async (id: string) => {
    if (!editName.trim()) return;
    setSavingId(id);
    try {
      const res = await fetch(`/api/expense-categories/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to rename category");
      setEditingId(null);
      toast.success("Category renamed");
      invalidateCategories();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setSavingId(id);
    try {
      const res = await fetch(`/api/expense-categories/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to delete category");
      }
      toast.success("Category deleted");
      invalidateCategories();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Expense Categories"
      description="Organize your expenses. Categories with expenses can be deactivated but not deleted."
      contentClassName="sm:max-w-lg"
    >
      {isLoading ? (
        <Loader variant="skeleton" shape="programs" className="max-w-none" />
      ) : (
        <div className="space-y-4">
          {/* Add category */}
          <div className="flex items-center gap-2">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New category name"
              maxLength={100}
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            />
            <Button
              size="sm"
              onClick={handleCreate}
              disabled={creating || newName.trim().length < 2}
            >
              <Plus className="h-4 w-4" />
              Add
            </Button>
          </div>

          {categories.length === 0 ? (
            <EmptyState
              icon={Tags}
              title="No categories yet"
              description="Add your first expense category above."
            />
          ) : (
            <ul className="divide-y rounded-lg border">
              {categories.map((category) => (
                <li
                  key={category.id}
                  className="flex items-center justify-between gap-2 px-3 py-2.5"
                >
                  {editingId === category.id ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <Input
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        maxLength={100}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleRename(category.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                      />
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Save name"
                        disabled={savingId === category.id}
                        onClick={() => handleRename(category.id)}
                      >
                        <Check className="h-4 w-4 text-success" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Cancel rename"
                        onClick={() => setEditingId(null)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <>
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={
                            "truncate text-sm " +
                            (category.isActive ? "" : "text-muted-foreground")
                          }
                        >
                          {category.name}
                        </span>
                        <Badge variant="secondary" className="shrink-0">
                          {category.expenseCount}
                        </Badge>
                        {!category.isActive && (
                          <Badge variant="outline" className="shrink-0">
                            Inactive
                          </Badge>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Rename ${category.name}`}
                          onClick={() => {
                            setEditingId(category.id);
                            setEditName(category.name);
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${category.name}`}
                          disabled={category.expenseCount > 0 || savingId === category.id}
                          title={
                            category.expenseCount > 0
                              ? "Deactivate instead — this category has expenses"
                              : "Delete category"
                          }
                          onClick={() => handleDelete(category.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                        <Switch
                          checked={category.isActive}
                          disabled={savingId === category.id}
                          aria-label={
                            category.isActive
                              ? `Deactivate ${category.name}`
                              : `Activate ${category.name}`
                          }
                          onCheckedChange={(checked) =>
                            handleToggleActive(category.id, checked)
                          }
                        />
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </ResponsiveDialog>
  );
}
