"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertProgramSchema } from "@/lib/schema";
import type { InsertProgram } from "@/lib/schema";
import { PageHeader } from "@/components/page-header";
import { EmptyState as SharedEmptyState } from "@/components/empty-state";
import { Loader } from "@/components/loader";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePrograms, type ProgramWithCount } from "@/hooks/use-programs";
import { useQueryClient } from "@tanstack/react-query";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import {
  LibraryBig,
  Plus,
  PencilIcon,
  Trash2,
  MoreVertical,
  BookOpen,
  Loader2,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Program form (create + edit share one dialog)
// ---------------------------------------------------------------------------

function ProgramFormDialog({
  program,
  trigger,
  open: controlledOpen,
  onOpenChange,
}: {
  program?: ProgramWithCount;
  trigger?: React.ReactNode;
  /** Controlled mode: pass open/onOpenChange (used by the card edit action). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const isEdit = Boolean(program);
  const [internalOpen, setInternalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const queryClient = useQueryClient();

  const open = controlledOpen ?? internalOpen;
  const setOpen = (value: boolean) => {
    onOpenChange?.(value);
    if (controlledOpen === undefined) setInternalOpen(value);
  };

  const form = useForm<InsertProgram>({
    resolver: zodResolver(insertProgramSchema),
    defaultValues: isEdit
      ? {
          name: program!.name,
          description: program!.description ?? "",
        }
      : {
          name: "",
          description: "",
        },
  });

  const onSubmit = async (data: InsertProgram) => {
    setIsSubmitting(true);
    try {
      const response = await fetch(
        isEdit ? `/api/programs/${program!.id}` : "/api/programs",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to save program");
      }

      queryClient.invalidateQueries({ queryKey: ["/api/programs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success(
        isEdit ? "Program updated successfully" : "Program created successfully"
      );

      form.reset();
      setOpen(false);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
            >
              <LibraryBig className="h-4 w-4" />
            </span>
            <span>{isEdit ? "Edit Program" : "Create Program"}</span>
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update the program details. Classes already assigned to it are kept."
              : "Group related classes under educational programs such as DEL, DIT, or Web Development."}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="rounded-lg border bg-muted/30 p-4">
              <div className="space-y-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Program Name *</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="e.g., Diploma in English Language"
                          {...field}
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
                          placeholder="What does this program cover? (optional)"
                          rows={3}
                          className="resize-none"
                          {...field}
                          value={field.value ?? ""}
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
                onClick={() => setOpen(false)}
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
                {isSubmitting
                  ? "Saving..."
                  : isEdit
                    ? "Update Program"
                    : "Create Program"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Program card
// ---------------------------------------------------------------------------

function ProgramCard({
  program,
  onDelete,
}: {
  program: ProgramWithCount;
  onDelete: (program: ProgramWithCount) => void;
}) {
  const isMobile = useIsMobile();
  const [editOpen, setEditOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const openEdit = () => {
    setDrawerOpen(false);
    setEditOpen(true);
  };

  const deleteProgram = () => {
    setDrawerOpen(false);
    onDelete(program);
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <LibraryBig className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold">{program.name}</p>
              <div className="mt-1">
                <Badge variant="outline">
                  <BookOpen className="mr-1 h-3 w-3" />
                  {program.classCount} class
                  {program.classCount !== 1 ? "es" : ""}
                </Badge>
              </div>
            </div>
          </div>

          {isMobile ? (
            <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
              <DrawerTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Program actions">
                  <MoreVertical />
                </Button>
              </DrawerTrigger>
              <DrawerContent className="max-h-[90vh]">
                <DrawerHeader>
                  <DrawerTitle>Actions</DrawerTitle>
                </DrawerHeader>
                <div className="space-y-2 p-4">
                  <Button
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={openEdit}
                  >
                    <PencilIcon className="mr-2 h-4 w-4" />
                    Edit Program
                  </Button>
                  <Button
                    variant="ghost"
                    className="w-full justify-start text-destructive"
                    onClick={deleteProgram}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete Program
                  </Button>
                </div>
              </DrawerContent>
            </Drawer>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Program actions">
                  <MoreVertical />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onSelect={(e) => e.preventDefault()}
                  onClick={openEdit}
                  className="cursor-pointer"
                >
                  <PencilIcon className="mr-2 h-4 w-4" />
                  Edit Program
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={(e) => e.preventDefault()}
                  onClick={deleteProgram}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete Program
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </CardHeader>

      <CardContent>
        {program.description ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            {program.description}
          </p>
        ) : (
          <p className="text-sm italic text-muted-foreground">
            No description yet.
          </p>
        )}
      </CardContent>

      {/* Edit dialog lives with the card so any trigger can open it */}
      <ProgramFormDialog
        program={program}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ProgramsClient() {
  const { data: programs = [], isLoading } = usePrograms();
  const [programToDelete, setProgramToDelete] =
    useState<ProgramWithCount | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const queryClient = useQueryClient();

  const handleDelete = async () => {
    if (!programToDelete) return;
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/programs/${programToDelete.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to delete program");
      }

      queryClient.invalidateQueries({ queryKey: ["/api/programs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success("Program deleted successfully");
      setProgramToDelete(null);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        description="Group related classes under educational programs such as DEL, DIT, or Web Development"
        actions={
          <ProgramFormDialog
            trigger={
              <Button className="sm:w-auto">
                <Plus />
                Add Program
              </Button>
            }
          />
        }
      />

      {isLoading ? (
        <Loader variant="skeleton" shape="classes" className="max-w-none" />
      ) : programs.length === 0 ? (
        <SharedEmptyState
          icon={LibraryBig}
          title="No programs yet"
          description="Create your first program to start organizing classes."
          action={
            <ProgramFormDialog
              trigger={
                <Button>
                  <Plus />
                  Add Program
                </Button>
              }
            />
          }
        />
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {programs.map((program) => (
            <ProgramCard
              key={program.id}
              program={program}
              onDelete={setProgramToDelete}
            />
          ))}
        </div>
      )}

      {/* Delete confirmation */}
      <DeleteConfirmationModal
        isOpen={Boolean(programToDelete)}
        onClose={() => setProgramToDelete(null)}
        onConfirm={handleDelete}
        title="Delete Program"
        description={`Are you sure you want to delete "${programToDelete?.name}"? Its classes will be kept but become uncategorized. Attendance and fee records are not affected.`}
        itemCount={programToDelete?.classCount}
        isDeleting={isDeleting}
      />
    </div>
  );
}
