"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
import { PageHeader } from "@/components/page-header";
import { EmptyState as SharedEmptyState } from "@/components/empty-state";
import { Loader } from "@/components/loader";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { SearchInput } from "@/components/filters/search-input";
import { useIsMobile } from "@/hooks/use-mobile";
import { useOriginParam } from "@/hooks/use-origin";
import { useTeachers, type TeacherWithCount } from "@/hooks/use-teachers";
import { TeacherFormDialog } from "@/components/teacher-form-dialog";
import { daysUntilIso, getContractState } from "@/lib/dates";
import { getInitials } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import {
  GraduationCap,
  Plus,
  PencilIcon,
  Trash2,
  MoreVertical,
  UserCheck,
  UserX,
  Search,
  AlertTriangle,
} from "lucide-react";

type StatusFilter = "all" | "active" | "inactive";
type ContractFilter = "all" | "valid" | "expiring" | "expired";

// ---------------------------------------------------------------------------
// Teacher card — the "scan layer": photo, name and status badges only.
// The whole card links to the profile; the actions menu sits on top of it.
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
  // Cards open the profile page; recorded so its back button returns here.
  const origin = useOriginParam();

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

  const contractState = getContractState(teacher.contractExpiryDate);
  const contractDays = teacher.contractExpiryDate
    ? daysUntilIso(teacher.contractExpiryDate)
    : 0;

  return (
    <div className="group relative">
      <Link
        href={`/teachers/${teacher.id}${origin}`}
        className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Open ${teacher.name}'s profile`}
      >
        <Card className={`relative h-full transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-primary/40 group-hover:shadow-md pt-4 ${contractState === "expired" && "border border-red-200 bg-red-50"}`}>
          {/* Contract flag pinned to the top-left corner border, so expiry
              status reads at a glance without crowding the name row (and
              clear of the actions menu in the opposite corner). Inside the
              card, so it lifts with it and a click still opens the profile. */}
          {contractState === "expired" && (
            <Badge
              variant="danger"
              className="absolute left-2 -top-4 z-10 shadow-xs"
            >
              <AlertTriangle className="mr-1 h-3 w-3" />
              Contract expired
            </Badge>
          )}
          {contractState === "expiring" && (
            <Badge
              variant="warning"
              className="absolute left-2 -top-4 z-10 shadow-xs"
            >
              <AlertTriangle className="mr-1 h-3 w-3" />
              {contractDays === 0
                ? "Contract expires today"
                : `Expires in ${contractDays} day${
                    contractDays === 1 ? "" : "s"
                  }`}
            </Badge>
          )}
          <CardContent className="flex items-center gap-4 px-4 py-4">
            <Avatar className="h-12 w-12 shrink-0 ring-2 ring-border">
              <AvatarImage src={teacher.avatar ?? undefined} alt={teacher.name} />
              <AvatarFallback className="bg-primary/10 text-sm font-semibold text-primary">
                {getInitials(teacher.name)}
              </AvatarFallback>
            </Avatar>

            {/* Right of the photo: name on top, badges under it. The right
                padding keeps both clear of the floating actions menu. */}
            <div className="min-w-0 flex-1 pr-7">
              <p className="truncate text-sm font-semibold leading-tight sm:text-base">
                {teacher.name}
              </p>

              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <Badge variant={teacher.isActive ? "success" : "secondary"}>
                  {teacher.isActive ? "Active" : "Inactive"}
                </Badge>
                <Badge variant="outline">
                  {teacher.classCount} class
                  {teacher.classCount !== 1 ? "es" : ""}
                </Badge>
              </div>
            </div>
          </CardContent>
        </Card>
      </Link>

      {/* Actions float above the link so a click never navigates. */}
      <div className="absolute right-2 top-2">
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

      {/* Edit dialog lives with the card so any trigger can open it */}
      <TeacherFormDialog
        teacher={teacher}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

interface TeachersClientProps {
  /**
   * Render this section's own PageHeader (description + New Teacher button).
   * The Staff page supplies one page-level header across both sections, so
   * it passes `false`; the empty-state action button is unaffected.
   */
  showHeader?: boolean;
}

export default function TeachersClient({ showHeader = true }: TeachersClientProps) {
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
        const body = await response.json().catch(() => null);
        throw new ApiError(body?.error || "Failed to update teacher status");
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
        const body = await response.json().catch(() => null);
        throw new ApiError(body?.error || "Failed to delete teacher");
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
        <Button className="sm:w-auto w-full">
          <Plus />
          New Teacher
        </Button>
      }
    />
  );

  return (
    <div className="space-y-6">
      {showHeader && (
        <PageHeader
          description="Manage the teacher roster. Classes reference these records, so names stay consistent everywhere."
          actions={addButton}
        />
      )}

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
        <Loader variant="skeleton" shape="teachers" className="max-w-none" />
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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
