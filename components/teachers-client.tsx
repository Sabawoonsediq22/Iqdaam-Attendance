"use client";

import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { insertTeacherSchema, teacherContractIssue } from "@/lib/schema";
import type { InsertTeacher } from "@/lib/schema";
import {
  daysUntilIso,
  formatIsoDate,
  getContractState,
  todayIsoDate,
} from "@/lib/dates";
import { PageHeader } from "@/components/page-header";
import { EmptyState as SharedEmptyState } from "@/components/empty-state";
import { Loader } from "@/components/loader";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { SearchInput } from "@/components/filters/search-input";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTeachers, type TeacherWithCount } from "@/hooks/use-teachers";
import { useQueryClient } from "@tanstack/react-query";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import {
  GraduationCap,
  Plus,
  PencilIcon,
  Trash2,
  MoreVertical,
  Loader2,
  Phone,
  Mail,
  BookOpen,
  UserCheck,
  UserX,
  Search,
  CalendarDays,
  CalendarClock,
  History,
  AlertTriangle,
} from "lucide-react";

type StatusFilter = "all" | "active" | "inactive";
type ContractFilter = "all" | "valid" | "expiring" | "expired";

// ---------------------------------------------------------------------------
// Teacher form (create + edit share one dialog)
// ---------------------------------------------------------------------------

function TeacherFormDialog({
  teacher,
  trigger,
  open: controlledOpen,
  onOpenChange,
}: {
  teacher?: TeacherWithCount;
  trigger?: React.ReactNode;
  /** Controlled mode: pass open/onOpenChange (used by the card edit action). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const isEdit = Boolean(teacher);
  const [internalOpen, setInternalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const queryClient = useQueryClient();

  const open = controlledOpen ?? internalOpen;
  const setOpen = (value: boolean) => {
    onOpenChange?.(value);
    if (controlledOpen === undefined) setInternalOpen(value);
  };

  const form = useForm<InsertTeacher>({
    resolver: zodResolver(insertTeacherSchema),
    defaultValues: isEdit
      ? {
          name: teacher!.name,
          specialization: teacher!.specialization ?? "",
          phone: teacher!.phone ?? "",
          email: teacher!.email ?? "",
          notes: teacher!.notes ?? "",
          joiningDate: teacher!.joiningDate ?? null,
          experience: teacher!.experience ?? null,
          contractExpiryDate: teacher!.contractExpiryDate ?? null,
          isActive: teacher!.isActive,
        }
      : {
          name: "",
          specialization: "",
          phone: "",
          email: "",
          notes: "",
          joiningDate: null,
          experience: null,
          contractExpiryDate: null,
        },
  });

  const onSubmit = async (data: InsertTeacher) => {
    // Cross-field rule the schema cannot express on its own (it stays a
    // plain object for the API's .partial()); surface it on the field.
    const contractIssue = teacherContractIssue(
      data.joiningDate,
      data.contractExpiryDate
    );
    if (contractIssue) {
      form.setError("contractExpiryDate", {
        type: "manual",
        message: contractIssue,
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(
        isEdit ? `/api/teachers/${teacher!.id}` : "/api/teachers",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to save teacher");
      }

      queryClient.invalidateQueries({ queryKey: ["/api/teachers"] });
      // A rename syncs the teacher name shown on every assigned class
      queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success(
        isEdit ? "Teacher updated successfully" : "Teacher added successfully"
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
              <GraduationCap className="h-4 w-4" />
            </span>
            <span>{isEdit ? "Edit Teacher" : "Add Teacher"}</span>
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update the teacher's details. Classes already assigned to them are kept."
              : "Register a teacher once and select them on every class instead of retyping their name."}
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
                      <FormLabel>Full Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g., John Smith" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="specialization"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Specialization</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="e.g., English Language (optional)"
                          {...field}
                          value={field.value ?? ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="phone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Phone</FormLabel>
                        <FormControl>
                          <Input
                            type="tel"
                            placeholder="e.g., 0700 000 000 (optional)"
                            {...field}
                            value={field.value ?? ""}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Email</FormLabel>
                        <FormControl>
                          <Input
                            type="email"
                            placeholder="e.g., john@example.com (optional)"
                            {...field}
                            value={field.value ?? ""}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="joiningDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Joining Date</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            max={todayIsoDate()}
                            {...field}
                            value={field.value ?? ""}
                            onChange={(event) => {
                              // The joining date participates in the
                              // cross-field contract rule — clear its stale
                              // error when either side changes.
                              form.clearErrors("contractExpiryDate");
                              field.onChange(
                                event.target.value === ""
                                  ? null
                                  : event.target.value
                              );
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="contractExpiryDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Contract Expiry Date</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(event) => {
                              form.clearErrors("contractExpiryDate");
                              field.onChange(
                                event.target.value === ""
                                  ? null
                                  : event.target.value
                              );
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="experience"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Experience</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            inputMode="numeric"
                            placeholder="e.g., 5 (optional)"
                            className="pr-16"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(event) => {
                              const raw = event.target.value;
                              field.onChange(raw === "" ? null : Number(raw));
                            }}
                          />
                          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
                            years
                          </span>
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="notes"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Notes</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Availability, subjects taught, or any other notes (optional)"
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

                {isEdit && (
                  <FormField
                    control={form.control}
                    name="isActive"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between gap-4 rounded-lg border bg-muted/40 px-4 py-3">
                        <div className="space-y-0.5">
                          <FormLabel className="text-sm">Active</FormLabel>
                          <p className="text-xs text-muted-foreground">
                            Inactive teachers stay on their existing classes but
                            are hidden from new class assignments.
                          </p>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value ?? false}
                            onCheckedChange={field.onChange}
                            aria-label="Teacher active status"
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                )}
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
                    ? "Update Teacher"
                    : "Add Teacher"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Teacher card
// ---------------------------------------------------------------------------

function TeacherCard({
  teacher,
  onDelete,
  onToggleActive,
}: {
  teacher: TeacherWithCount;
  onDelete: (teacher: TeacherWithCount) => void;
  onToggleActive: (teacher: TeacherWithCount) => void;
}) {
  const isMobile = useIsMobile();
  const [editOpen, setEditOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const openEdit = () => {
    setDrawerOpen(false);
    setEditOpen(true);
  };

  const runDelete = () => {
    setDrawerOpen(false);
    onDelete(teacher);
  };

  const runToggle = () => {
    setDrawerOpen(false);
    onToggleActive(teacher);
  };

  const actions = (
    <>
      <Button
        variant="ghost"
        className="w-full justify-start"
        onClick={openEdit}
      >
        <PencilIcon className="mr-2 h-4 w-4" />
        Edit Teacher
      </Button>
      <Button variant="ghost" className="w-full justify-start" onClick={runToggle}>
        {teacher.isActive ? (
          <>
            <UserX className="mr-2 h-4 w-4" />
            Deactivate
          </>
        ) : (
          <>
            <UserCheck className="mr-2 h-4 w-4" />
            Activate
          </>
        )}
      </Button>
      <Button
        variant="ghost"
        className="w-full justify-start text-destructive"
        onClick={runDelete}
      >
        <Trash2 className="mr-2 h-4 w-4" />
        Delete Teacher
      </Button>
    </>
  );

  const details = [teacher.specialization, teacher.phone, teacher.email].filter(
    Boolean
  ) as string[];

  const contractState = getContractState(teacher.contractExpiryDate);
  const contractDays = teacher.contractExpiryDate
    ? daysUntilIso(teacher.contractExpiryDate)
    : 0;

  const employment = [
    teacher.joiningDate
      ? {
          icon: CalendarDays,
          text: `Joined ${formatIsoDate(teacher.joiningDate)}`,
        }
      : null,
    teacher.experience !== null && teacher.experience !== undefined
      ? {
          icon: History,
          text: `${teacher.experience} year${
            teacher.experience === 1 ? "" : "s"
          } experience`,
        }
      : null,
    teacher.contractExpiryDate
      ? {
          icon: CalendarClock,
          text: `${
            contractState === "expired" ? "Contract ended" : "Contract until"
          } ${formatIsoDate(teacher.contractExpiryDate)}`,
        }
      : null,
  ].filter(Boolean) as { icon: typeof CalendarDays; text: string }[];

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold">{teacher.name}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <Badge variant={teacher.isActive ? "success" : "secondary"}>
                  {teacher.isActive ? "Active" : "Inactive"}
                </Badge>
                {contractState === "expired" && (
                  <Badge variant="danger">
                    <AlertTriangle className="mr-1 h-3 w-3" />
                    Contract expired
                  </Badge>
                )}
                {contractState === "expiring" && (
                  <Badge variant="warning">
                    <AlertTriangle className="mr-1 h-3 w-3" />
                    {contractDays === 0
                      ? "Contract expires today"
                      : `Expires in ${contractDays} day${
                          contractDays === 1 ? "" : "s"
                        }`}
                  </Badge>
                )}
                <Badge variant="outline">
                  <BookOpen className="mr-1 h-3 w-3" />
                  {teacher.classCount} class
                  {teacher.classCount !== 1 ? "es" : ""}
                </Badge>
              </div>
            </div>
          </div>

          {isMobile ? (
            <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
              <DrawerTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Teacher actions">
                  <MoreVertical />
                </Button>
              </DrawerTrigger>
              <DrawerContent className="max-h-[90vh]">
                <DrawerHeader>
                  <DrawerTitle>Actions</DrawerTitle>
                </DrawerHeader>
                <div className="space-y-2 p-4">{actions}</div>
              </DrawerContent>
            </Drawer>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Teacher actions">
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
                  Edit Teacher
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={(e) => e.preventDefault()}
                  onClick={runToggle}
                  className="cursor-pointer"
                >
                  {teacher.isActive ? (
                    <>
                      <UserX className="mr-2 h-4 w-4" />
                      Deactivate
                    </>
                  ) : (
                    <>
                      <UserCheck className="mr-2 h-4 w-4" />
                      Activate
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={(e) => e.preventDefault()}
                  onClick={runDelete}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete Teacher
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-2">
        {employment.length > 0 && (
          <ul className="space-y-1.5 text-sm text-muted-foreground">
            {employment.map((item) => (
              <li key={item.text} className="flex items-center gap-2">
                <item.icon className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate">{item.text}</span>
              </li>
            ))}
          </ul>
        )}

        {details.length > 0 ? (
          <ul className="space-y-1.5 text-sm text-muted-foreground">
            {teacher.specialization && (
              <li className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate">{teacher.specialization}</span>
              </li>
            )}
            {teacher.phone && (
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate">{teacher.phone}</span>
              </li>
            )}
            {teacher.email && (
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0" aria-hidden />
                <span className="truncate">{teacher.email}</span>
              </li>
            )}
          </ul>
        ) : (
          <p className="text-sm italic text-muted-foreground">
            No contact details yet.
          </p>
        )}

        {teacher.notes && (
          <p className="text-sm leading-relaxed text-muted-foreground">
            {teacher.notes}
          </p>
        )}
      </CardContent>

      {/* Edit dialog lives with the card so any trigger can open it */}
      <TeacherFormDialog
        teacher={teacher}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function TeachersClient() {
  const { data: teachers = [], isLoading, isError, refetch } = useTeachers();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [contract, setContract] = useState<ContractFilter>("all");
  const [teacherToDelete, setTeacherToDelete] =
    useState<TeacherWithCount | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const queryClient = useQueryClient();

  const filteredTeachers = useMemo(() => {
    const searchLower = search.trim().toLowerCase();
    return teachers.filter((teacher) => {
      if (status === "active" && !teacher.isActive) return false;
      if (status === "inactive" && teacher.isActive) return false;
      // "valid" deliberately excludes teachers with no contract on record —
      // it answers "whose contract is fine?", not "who has a contract?".
      if (contract !== "all") {
        if (getContractState(teacher.contractExpiryDate) !== contract)
          return false;
      }
      if (!searchLower) return true;
      return `${teacher.name} ${teacher.specialization ?? ""} ${
        teacher.phone ?? ""
      } ${teacher.email ?? ""}`
        .toLowerCase()
        .includes(searchLower);
    });
  }, [teachers, search, status, contract]);

  const handleToggleActive = async (teacher: TeacherWithCount) => {
    try {
      const response = await fetch(`/api/teachers/${teacher.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !teacher.isActive }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update teacher status");
      }

      queryClient.invalidateQueries({ queryKey: ["/api/teachers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success(
        teacher.isActive
          ? `"${teacher.name}" deactivated`
          : `"${teacher.name}" activated`
      );
    } catch (error) {
      toast.error(humanizeError(error));
    }
  };

  const handleDelete = async () => {
    if (!teacherToDelete) return;
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/teachers/${teacherToDelete.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to delete teacher");
      }

      queryClient.invalidateQueries({ queryKey: ["/api/teachers"] });
      queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success("Teacher deleted successfully");
      setTeacherToDelete(null);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsDeleting(false);
    }
  };

  const requestDelete = (teacher: TeacherWithCount) => {
    // Teachers who still teach classes cannot be deleted — explain instead
    // of firing a request we know will be rejected.
    if (teacher.classCount > 0) {
      toast.error(
        `"${teacher.name}" is assigned to ${teacher.classCount} class${
          teacher.classCount === 1 ? "" : "es"
        }. Reassign those classes or deactivate the teacher instead.`
      );
      return;
    }
    setTeacherToDelete(teacher);
  };

  const addButton = (
    <TeacherFormDialog
      trigger={
        <Button className="sm:w-auto">
          <Plus />
          Add Teacher
        </Button>
      }
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader
        description="Manage the teacher roster. Classes reference these records, so names stay consistent everywhere."
        actions={addButton}
      />

      {/* Toolbar: search + status filter (same treatment as the classes bar) */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search by name, subject, phone, or email"
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Select
            value={status}
            onValueChange={(value) => setStatus(value as StatusFilter)}
          >
            <SelectTrigger
              className="w-full sm:w-40"
              aria-label="Filter by status"
            >
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={contract}
            onValueChange={(value) => setContract(value as ContractFilter)}
          >
            <SelectTrigger
              className="w-full sm:w-44"
              aria-label="Filter by contract"
            >
              <SelectValue placeholder="Contract" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Contracts</SelectItem>
              <SelectItem value="valid">Valid</SelectItem>
              <SelectItem value="expiring">Expiring Soon</SelectItem>
              <SelectItem value="expired">Expired</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {isLoading ? (
        <Loader variant="skeleton" shape="classes" className="max-w-none" />
      ) : isError ? (
        <SharedEmptyState
          icon={Search}
          title="Couldn't load teachers"
          description="Something went wrong while fetching the teacher roster. Please try again."
          action={
            <Button variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      ) : teachers.length === 0 ? (
        <SharedEmptyState
          icon={GraduationCap}
          title="No teachers yet"
          description="Register your first teacher so classes can be assigned to them."
          action={addButton}
        />
      ) : filteredTeachers.length === 0 ? (
        <SharedEmptyState
          icon={Search}
          title="No teachers match your search"
          description="Try a different name or clear the filters."
          action={
            <Button
              variant="outline"
              onClick={() => {
                setSearch("");
                setStatus("all");
                setContract("all");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filteredTeachers.map((teacher) => (
            <TeacherCard
              key={teacher.id}
              teacher={teacher}
              onDelete={requestDelete}
              onToggleActive={handleToggleActive}
            />
          ))}
        </div>
      )}

      {/* Delete confirmation */}
      <DeleteConfirmationModal
        isOpen={Boolean(teacherToDelete)}
        onClose={() => setTeacherToDelete(null)}
        onConfirm={handleDelete}
        title="Delete Teacher"
        description={`Are you sure you want to delete "${teacherToDelete?.name}"? This cannot be undone.`}
        isDeleting={isDeleting}
      />
    </div>
  );
}
