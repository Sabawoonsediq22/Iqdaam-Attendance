"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Users, Search, Plus, MoreVertical, PencilIcon, Trash2, User, Banknote } from "lucide-react";
import type { Student, Class, StudentClass } from "@/lib/schema";
import AddStudentModal from "@/components/AddStudentModal";
import EditStudentModal from "@/components/EditStudentModal";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { useQueryClient } from "@tanstack/react-query";
import OfflineIndicator from "@/components/OfflineIndicator";
import { Loader } from "@/components/loader";
import { CollectPaymentDialog } from "@/components/collect-payment-dialog";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { SearchInput } from "@/components/filters/search-input";
import { getInitials, getStudentAvatarSrc } from "@/lib/utils";
import { useOriginParam } from "@/hooks/use-origin";
import { useIsMobile } from "@/hooks/use-mobile";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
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

/**
 * One student in the class grid. The card itself is the link to the profile;
 * the actions menu floats above it — exactly like the teacher cards — so
 * opening the menu never navigates, and the text keeps right padding clear of
 * the button.
 */
function StudentCard({
  student,
  origin,
  onCollect,
}: {
  student: Student;
  origin: string;
  onCollect: (studentId: string) => void;
}) {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const openEdit = () => {
    setDrawerOpen(false);
    setEditOpen(true);
  };

  const openDelete = () => {
    setDrawerOpen(false);
    setDeleteOpen(true);
  };

  const openCollect = () => {
    setDrawerOpen(false);
    onCollect(student.id);
  };

  const confirmDelete = async () => {
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/students/${student.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new ApiError(body?.error || "Failed to delete student");
      }

      await queryClient.invalidateQueries({ queryKey: ["/api/students"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      await queryClient.invalidateQueries({
        queryKey: ["/api/student-classes"],
      });
      await queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      await queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success("Student deleted successfully");
      setDeleteOpen(false);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsDeleting(false);
    }
  };

  // Drawer version of the menu (small screens), mirroring the teacher cards.
  const actions = (
    <>
      <Button
        variant="ghost"
        className="w-full justify-start"
        onClick={openCollect}
      >
        <Banknote className="mr-2 h-4 w-4" />
        Collect Payment
      </Button>
      <Button
        variant="ghost"
        className="w-full justify-start"
        onClick={openEdit}
      >
        <PencilIcon className="mr-2 h-4 w-4" />
        Edit Student
      </Button>
      <Button
        variant="ghost"
        className="w-full justify-start text-destructive"
        onClick={openDelete}
      >
        <Trash2 className="mr-2 h-4 w-4" />
        Delete Student
      </Button>
    </>
  );

  return (
    <div className="group relative">
      <Link
        href={`/students/${student.id}${origin}`}
        aria-label={`Open ${student.name}'s profile`}
        className="flex items-center gap-3 rounded-lg border p-4 outline-none transition-all duration-200 hover:border-primary/40 hover:bg-muted/50 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring group-hover:-translate-y-0.5"
      >
        <Avatar className="h-12 w-12 shrink-0">
          <AvatarImage
            src={getStudentAvatarSrc(student.avatar, student.gender)}
            alt={student.name}
          />
          <AvatarFallback>{getInitials(student.name)}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1 pr-7">
          <p className="truncate font-medium">{student.name}</p>
          <p className="truncate text-sm text-muted-foreground">
            {student.fatherName}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {student.phone || "No phone number"}
          </p>
        </div>
      </Link>

      {/* Actions float above the link so a click never navigates. */}
      <div className="absolute right-2 top-2">
        {isMobile ? (
          <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
            <DrawerTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Student actions">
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
              <Button variant="ghost" size="icon" aria-label="Student actions">
                <MoreVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem
                onSelect={(e) => e.preventDefault()}
                onClick={openCollect}
                className="cursor-pointer"
              >
                <Banknote className="mr-2 h-4 w-4" />
                Collect Payment
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={(e) => e.preventDefault()}
                onClick={openEdit}
                className="cursor-pointer"
              >
                <PencilIcon className="mr-2 h-4 w-4" />
                Edit Student
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={(e) => e.preventDefault()}
                onClick={openDelete}
                className="cursor-pointer text-destructive focus:text-destructive"
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete Student
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Edit + delete live with the card so any trigger can open them */}
      <EditStudentModal
        student={student}
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        onSuccess={() => setEditOpen(false)}
      />
      <DeleteConfirmationModal
        isOpen={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={confirmDelete}
        title="Delete Student"
        description={`Are you sure you want to delete ${student.name}? This action cannot be undone and will also remove all attendance records for this student.`}
        isDeleting={isDeleting}
      />
    </div>
  );
}

export default function StudentsPage() {
  const [searchTerm, setSearchTerm] = useState("");
  const [collectStudentId, setCollectStudentId] = useState<string | null>(null);
  const [collectOpen, setCollectOpen] = useState(false);
  const queryClient = useQueryClient();
  // Cards open the profile page; recorded so its back button returns here.
  const origin = useOriginParam();

  const { data: students = [], isLoading: studentsLoading } = useQuery<
    Student[]
  >({
    queryKey: ["/api/students"],
  });

  const { data: classes = [], isLoading: classesLoading } = useQuery<Class[]>({
    queryKey: ["/api/classes"],
  });

  const { data: studentClasses = [] } = useQuery<StudentClass[]>({
    queryKey: ["/api/student-classes"],
  });

  const handleStudentAdded = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/students"] });
    queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
    queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
    queryClient.invalidateQueries({ queryKey: ["/api/student-classes"] });
  };

  const handleCollect = (studentId: string) => {
    setCollectStudentId(studentId);
    setCollectOpen(true);
  };

  // Deduplicate students by ID to prevent duplicate keys
  const uniqueStudents = students.reduce((acc, student) => {
    if (!acc.has(student.id)) {
      acc.set(student.id, student);
    }
    return acc;
  }, new Map());

  const filteredStudents = Array.from(uniqueStudents.values()).filter(
    (student) =>
      student.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (student.studentId?.toLowerCase().includes(searchTerm.toLowerCase()) ??
        false) ||
      (student.email?.toLowerCase().includes(searchTerm.toLowerCase()) ?? false)
  );

  const getClassName = (classId: string) => {
    const cls = classes.find((c) => c.id === classId);
    return cls
      ? `${cls.name} - ${(cls as { subject?: string }).subject || "No Subject"}`
      : "Unknown Class";
  };

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const unusedVariable = getClassName;

  const studentsByClass = classes
    .map((cls) => {
      // Get unique student-class relationships to prevent duplicate keys
      const uniqueStudentClasses = studentClasses.reduce((acc, sc) => {
        const key = `${sc.studentId}-${sc.classId}`;
        if (!acc.has(key)) {
          acc.set(key, sc);
        }
        return acc;
      }, new Map());

      return {
        class: cls,
        students: filteredStudents.filter((student) =>
          Array.from(uniqueStudentClasses.values()).some(
            (sc) => sc.studentId === student.id && sc.classId === cls.id
          )
        ),
      };
    })
    .filter((group) => group.students.length > 0);

  // Students who belong to no class yet. (The list endpoint used to
  // inner-join enrollments, which hid exactly these students from every
  // screen — including the one needed to enroll them.)
  const enrolledStudentIds = new Set(
    studentClasses.map((sc) => sc.studentId)
  );
  const unassignedStudents = filteredStudents.filter(
    (student) => !enrolledStudentIds.has(student.id)
  );
  const hasAnyStudent = studentsByClass.length > 0 || unassignedStudents.length > 0;

  return (
    <div className="space-y-6">
      <OfflineIndicator />

      <PageHeader
        description="Manage student information and class assignments"
        actions={
          <AddStudentModal
            onSuccess={handleStudentAdded}
            trigger={
              <Button className="w-full">
                <Plus className="sm:mr-2" />
                <p>New Student</p>
              </Button>
            }
          />
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={searchTerm}
          onChange={setSearchTerm}
          placeholder="Search students..."
        />
        <Badge variant="secondary" className="w-30 ml-auto">Total {students.length} students</Badge>
      </div>

      {studentsLoading || classesLoading ? (
        <Loader variant="skeleton" shape="students" className="max-w-none" />
      ) : (
        <>
          <div className="space-y-6">
            {studentsByClass.map(({ class: cls, students: classStudents }) => (
              <Card key={cls.id}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Users className="h-5 w-5" />
                    {cls.name}
                    <Badge variant="outline" className="ml-auto">
                      {classStudents.length} students
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {classStudents.map((student) => (
                      <StudentCard
                        key={`${cls.id}-${student.id}`}
                        student={student}
                        origin={origin}
                        onCollect={handleCollect}
                      />
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}

            {/* Students with no class yet — visible, and one click from their
                profile's "Enroll in Class" action. */}
            {unassignedStudents.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <User className="h-5 w-5" />
                    Not in a class yet
                    <Badge variant="outline" className="ml-auto">
                      {unassignedStudents.length} student
                      {unassignedStudents.length === 1 ? "" : "s"}
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {unassignedStudents.map((student) => (
                      <StudentCard
                        key={student.id}
                        student={student}
                        origin={origin}
                        onCollect={handleCollect}
                      />
                    ))}
                  </div>
                  <p className="mt-4 text-sm text-muted-foreground">
                    Open a student and use &quot;Enroll in Class&quot; to add
                    them to a class.
                  </p>
                </CardContent>
              </Card>
            )}

            {!hasAnyStudent && searchTerm && (
              <EmptyState
                icon={Search}
                title="No students found"
                description="Try adjusting your search terms or add new students."
              />
            )}

            {!hasAnyStudent && !searchTerm && (
              <EmptyState
                icon={Users}
                title="No students yet"
                description="Add students to see them organized by class."
              />
            )}
          </div>
        </>
      )}

      <CollectPaymentDialog
        open={collectOpen}
        onOpenChange={setCollectOpen}
        studentId={collectStudentId}
      />
    </div>
  );
}
