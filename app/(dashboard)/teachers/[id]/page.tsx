"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { EmptyState } from "@/components/empty-state";
import { Loader } from "@/components/loader";
import { DetailRow } from "@/components/detail-row";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { TeacherFormDialog } from "@/components/teacher-form-dialog";
import { TeacherAvatarDialog } from "@/components/teacher-avatar-dialog";
import { useTeachers } from "@/hooks/use-teachers";
import { daysUntilIso, formatIsoDate, getContractState } from "@/lib/dates";
import { getInitials } from "@/lib/utils";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import {
  backLabelFor,
  resolveBackHref,
} from "@/hooks/use-origin";
import { toast } from "sonner";
import type { Class } from "@/lib/schema";
import {
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  Camera,
  Clock,
  GraduationCap,
  History,
  Mail,
  PencilIcon,
  Phone,
  Search,
  StickyNote,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Image from "next/image";

/** Values a profile field may not have — shown in a muted italic. */
const placeholder = (
  <span className="italic text-muted-foreground">Not provided</span>
);

export default function TeacherProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();

  // Where this profile was opened from (list, class card, …) — the back button
  // returns there instead of always landing on the teachers list.
  const searchParams = useSearchParams();
  const backHref = resolveBackHref(searchParams, "/teachers");
  const backLabel = backLabelFor(searchParams, "Back to Teachers");

  const {
    data: teachers = [],
    isLoading,
    isError,
    refetch,
  } = useTeachers();
  const { data: classes = [], isLoading: classesLoading } = useQuery<Class[]>({
    queryKey: ["/api/classes"],
    queryFn: async () => {
      const res = await fetch("/api/classes", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch classes");
      return res.json();
    },
  });

  const [editOpen, setEditOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);

  const teacher = teachers.find((item) => item.id === id);
  const teacherClasses = classes.filter((cls) => cls.teacherId === id);

  const contractState = getContractState(teacher?.contractExpiryDate);
  const contractDays = teacher?.contractExpiryDate
    ? daysUntilIso(teacher.contractExpiryDate)
    : 0;

  const handleDelete = async () => {
    if (!teacher) return;
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/teachers/${teacher.id}`, {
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
      router.push("/teachers");
    } catch (error) {
      toast.error(humanizeError(error));
      setIsDeleting(false);
    }
  };

  const requestDelete = () => {
    if (!teacher) return;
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
    setDeleteOpen(true);
  };

  const backButton = (
    <Link
      href={backHref}
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" />
      {backLabel}
    </Link>
  );

  if (isLoading) {
    return (
      <div className="space-y-6">
        {backButton}
        <Loader variant="skeleton" shape="profile" className="max-w-none" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-6">
        {backButton}
        <EmptyState
          icon={Search}
          title="Couldn't load this teacher"
          description="Something went wrong while fetching the roster. Please try again."
          action={
            <Button variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  if (!teacher) {
    return (
      <div className="space-y-6">
        {backButton}
        <EmptyState
          icon={GraduationCap}
          title="Teacher not found"
          description="This teacher may have been deleted, or the link is incorrect."
          action={
            <Button variant="outline" onClick={() => router.push("/teachers")}>
              Back to Teachers
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {backButton}

      {/* Hero: identity, status and the page-level actions */}
      <Card className="overflow-hidden">
        <div
          aria-hidden
          className="h-20 bg-linear-to-r from-primary/25 via-primary/10 to-transparent"
        />
        <CardContent className="-mt-12 pb-6">
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-end">
            <div className="relative">
              <button
                type="button"
                onClick={() => setViewerOpen(true)}
                aria-label={`View ${teacher.name}'s profile picture`}
                title="View profile picture"
                className="cursor-zoom-in rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Avatar className="h-24 w-24 ring-4 ring-background shadow-lg">
                  <AvatarImage
                    src={teacher.avatar ?? undefined}
                    alt={teacher.name}
                  />
                  <AvatarFallback className="bg-primary/15 text-2xl font-bold text-primary">
                  {getInitials(teacher.name)}
                  </AvatarFallback>
                </Avatar>
              </button>
              <button
                type="button"
                onClick={() => setAvatarOpen(true)}
                aria-label="Change profile photo"
                title="Change profile photo"
                className="absolute bottom-0 right-0 rounded-full bg-primary p-2 text-primary-foreground shadow-md transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Camera className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="min-w-0 flex-1 text-center sm:pb-1 sm:text-left">
              <h1 className="truncate text-2xl font-bold tracking-tight">
                {teacher.name}
              </h1>
              {teacher.specialization && (
                <p className="truncate text-sm text-muted-foreground">
                  {teacher.specialization}
                </p>
              )}
              <div className="mt-2 flex flex-wrap justify-center gap-1.5 sm:justify-start">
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
                  {teacher.classCount} class
                  {teacher.classCount !== 1 ? "es" : ""}
                </Badge>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-2 sm:pb-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditOpen(true)}
              >
                <PencilIcon className="mr-2 h-4 w-4" />
                Edit
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={requestDelete}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Facts */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Contact</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <DetailRow icon={Mail} label="Email">
              {teacher.email || placeholder}
            </DetailRow>
            <DetailRow icon={Phone} label="Phone">
              {teacher.phone || placeholder}
            </DetailRow>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Employment</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <DetailRow icon={CalendarDays} label="Joined">
              {teacher.joiningDate ? (
                formatIsoDate(teacher.joiningDate)
              ) : (
                <span className="italic text-muted-foreground">
                  Not recorded
                </span>
              )}
            </DetailRow>
            <DetailRow icon={History} label="Experience">
              {teacher.experience !== null && teacher.experience !== undefined ? (
                <>
                  {teacher.experience} year
                  {teacher.experience === 1 ? "" : "s"}
                </>
              ) : (
                <span className="italic text-muted-foreground">
                  Not recorded
                </span>
              )}
            </DetailRow>
            <DetailRow icon={CalendarClock} label="Contract">
              {teacher.contractExpiryDate ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>
                    {contractState === "expired" ? "Ended" : "Until"}{" "}
                    {formatIsoDate(teacher.contractExpiryDate)}
                  </span>
                  {contractState === "expired" && (
                    <Badge variant="danger">Expired</Badge>
                  )}
                  {contractState === "expiring" && (
                    <Badge variant="warning">Expiring soon</Badge>
                  )}
                  {contractState === "valid" && (
                    <Badge variant="success">Valid</Badge>
                  )}
                </span>
              ) : (
                <span className="italic text-muted-foreground">
                  No contract on record
                </span>
              )}
            </DetailRow>
          </CardContent>
        </Card>
      </div>


      {/* Classes taught */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            Classes taught
          </CardTitle>
          <Badge variant="outline">
            {teacherClasses.length} class{teacherClasses.length === 1 ? "" : "es"}
          </Badge>
        </CardHeader>
        <CardContent>
          {classesLoading ? (
            <Loader
              variant="skeleton"
              shape="class-list"
              className="max-w-none"
            />
          ) : teacherClasses.length === 0 ? (
            <p className="text-sm italic text-muted-foreground">
              Not assigned to any class yet. Use Edit to update this teacher, or
              assign them from a class form.
            </p>
          ) : (
            <ul className="divide-y">
              {teacherClasses.map((cls) => (
                <li key={cls.id}>
                  <Link
                    href="/classes"
                    className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {cls.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        Starts {formatIsoDate(cls.startDate)}
                      </p>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" aria-hidden />
                      {cls.time}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Notes */}
      {teacher.notes && (
        <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <StickyNote className="h-4 w-4 text-primary" aria-hidden />
            Notes
          </CardTitle>
        </CardHeader>
        <CardContent>
            <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
              {teacher.notes}
            </p>
        </CardContent>
      </Card>
      )}

      <TeacherFormDialog
        teacher={teacher}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      <TeacherAvatarDialog
        teacher={teacher}
        open={avatarOpen}
        onOpenChange={setAvatarOpen}
      />
      <DeleteConfirmationModal
        isOpen={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
        title="Delete Teacher"
        description={`Are you sure you want to delete "${teacher.name}"? This cannot be undone.`}
        isDeleting={isDeleting}
      />

      {/* Full-size profile picture */}
          <Dialog open={viewerOpen} onOpenChange={setViewerOpen}>
            <DialogContent className="sm:max-w-2xl">
              <DialogHeader>
                <DialogTitle>Teacher {teacher.name} — Profile Picture</DialogTitle>
                <DialogDescription>
                  Full-size profile picture for teacher {teacher.name}.
                </DialogDescription>
              </DialogHeader>
              <div className="relative h-[60vh] w-full">
                <Image
                  src={teacher.avatar || ""}
                  alt={`${teacher.name} avatar`}
                  fill
                  className="rounded-lg object-contain"
                />
              </div>
            </DialogContent>
          </Dialog>
    </div>
  );
}
