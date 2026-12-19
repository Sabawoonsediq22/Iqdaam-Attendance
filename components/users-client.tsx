"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";

import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/searchable-select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Users,
  MoreVertical,
  CheckCircle,
  Trash2,
  Crown,
  Link2,
  Unlink,
  Plus,
  Loader2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Loader } from "@/components/loader";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { toast } from "sonner";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { useUsers, type StaffUser } from "@/hooks/use-users";
import { useTeachers } from "@/hooks/use-teachers";

/** Session user as the app populates it — next-auth's type has no id/role. */
interface SessionUser {
  id?: string;
  name?: string | null;
  role?: string;
}

interface UsersClientProps {
  /**
   * Render the section's own PageHeader. The Staff page supplies one
   * page-level header across both sections, so it passes `false` and keeps
   * the section headerless.
   */
  showHeader?: boolean;
}

// ---------------------------------------------------------------------------
// Accounts section of the Staff page: who can sign in, their role, and
// approval state. Teacher *records* live in the Teachers section — an account
// here may or may not be linked to one.
// ---------------------------------------------------------------------------

export default function UsersClient({ showHeader = true }: UsersClientProps) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();

  const [selectedUser, setSelectedUser] = useState<StaffUser | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // "Create user" dialog state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createRole, setCreateRole] = useState<"admin" | "teacher">("admin");

  // "Link to teacher…" dialog: which account is being linked and the roster
  // record picked for it.
  const [linkTarget, setLinkTarget] = useState<StaffUser | null>(null);
  const [pickedTeacherId, setPickedTeacherId] = useState("");

  const { data: users = [], isLoading } = useUsers();

  // Roster records for the link dialog. Same react-query key as the Staff
  // page's Teachers tab, so this is the same cache entry, not a new request.
  const { data: teachers = [] } = useTeachers();

  // The server allows one account per roster record (unique index), so only
  // offer records that aren't already held by a different account — otherwise
  // the dialog would only ever fail with a conflict.
  const takenTeacherIds = new Set(
    users
      .filter((user) => user.teacherId && user.id !== linkTarget?.id)
      .map((user) => user.teacherId as string)
  );
  const linkableTeachers = teachers.filter(
    (teacher) => !takenTeacherIds.has(teacher.id)
  );

  const createUserMutation = useMutation({
    mutationFn: async ({ name, email, role }: { name: string; email: string; role: string }) => {
      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, role }),
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to create user");
      }
      return res.json();
    },
    onSuccess: (data) => {
      toast.dismiss();
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/unread"] });
      setIsCreateOpen(false);
      setCreateName("");
      setCreateEmail("");
      setCreateRole("admin");
      toast.success(data.message);
    },
    onError: (error) => {
      toast.dismiss();
      toast.error(error.message || "Failed to create user");
    },
  });

  const handleCreateUser = () => {
    if (!createName.trim() || !createEmail.trim()) return;
    toast.loading("Creating user...");
    createUserMutation.mutate({
      name: createName.trim(),
      email: createEmail.trim(),
      role: createRole,
    });
  };

  const deleteMutation = useMutation({
    mutationFn: async (userId: string) => {
      const res = await fetch(`/api/users/${userId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to delete user");
      }
      return res.json();
    },
    onSuccess: (_data, userId) => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/unread"] });

      const actorName = (session?.user as SessionUser)?.name || "Admin";
      toast.success(`${actorName} deleted ${userId}`);

      setIsDeleteModalOpen(false);
      setSelectedUser(null);
    },
    onError: (error) => {
      toast.error(error.message || "Failed to delete user");
    },
  });

  // Promotion and demotion share one mutation — both are a PATCH of
  // users.role. The server validates the role, refuses self-changes and the
  // last-admin demotion, writes the role_audit_logs row and notifies every
  // admin (plus the user affected), so the client only refreshes its queries.
  const roleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: "admin" | "teacher" }) => {
      const res = await fetch(`/api/users/${userId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ role }),
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to update user role");
      }
      return res.json();
    },
    onSuccess: (_data, { userId, role }) => {
      toast.dismiss();
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications/unread"] });

      const targetUser = users.find(u => u.id === userId);
      const actorName = (session?.user as SessionUser)?.name || "Admin";
      toast.success(
        role === "admin"
          ? `${actorName} upgraded ${targetUser?.name} to admin`
          : `${actorName} demoted ${targetUser?.name} to teacher`
      );
    },
    onError: (error) => {
      toast.dismiss();
      toast.error(error.message || "Failed to update user role");
    },
  });

  // Linking an account to a roster record is what turns on class scoping for
  // that teacher: the server reads users.teacherId to decide which classes
  // the account may see. Both directions go through the same PATCH.
  const linkMutation = useMutation({
    mutationFn: async ({
      userId,
      teacherId,
    }: {
      userId: string;
      teacherId: string | null;
    }) => {
      const res = await fetch(`/api/users/${userId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ teacherId }),
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to update teacher link");
      }
      return res.json();
    },
    onSuccess: (_data, { teacherId }) => {
      toast.dismiss();
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });

      const targetName = linkTarget?.name;
      const teacherName = teachers.find((t) => t.id === teacherId)?.name;
      toast.success(
        teacherId
          ? `Linked ${targetName} to ${teacherName}`
          : `Unlinked ${targetName} from their teacher record`
      );
      setLinkTarget(null);
      setPickedTeacherId("");
    },
    onError: (error) => {
      toast.dismiss();
      toast.error(error.message || "Failed to update teacher link");
    },
  });

  const handleDelete = (user: StaffUser) => {
    setSelectedUser(user);
    setIsDeleteModalOpen(true);
  };

  const handleRoleChange = (userId: string, role: "admin" | "teacher") => {
    toast.loading(
      role === "admin" ? "Upgrading user to admin..." : "Demoting user to teacher..."
    );
    roleMutation.mutate({ userId, role });
  };

  const handleOpenLink = (user: StaffUser) => {
    setLinkTarget(user);
    setPickedTeacherId("");
  };

  const handleUnlink = (user: StaffUser) => {
    toast.loading("Unlinking teacher record...");
    linkMutation.mutate({ userId: user.id, teacherId: null });
  };

  const handleConfirmLink = () => {
    if (!linkTarget || !pickedTeacherId) return;
    toast.loading("Linking teacher record...");
    linkMutation.mutate({
      userId: linkTarget.id,
      teacherId: pickedTeacherId,
    });
  };

  const confirmDelete = async () => {
    if (!selectedUser) return;

    setIsDeleting(true);
    try {
      await deleteMutation.mutateAsync(selectedUser.id);
    } finally {
      setIsDeleting(false);
    }
  };

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const getStatusBadge = () => {
    return (
      <Badge variant="success">
        <CheckCircle className="h-3 w-3 mr-1" />
        Active
      </Badge>
    );
  };

  const getRoleBadge = (role: string) => {
    if (role === "admin") {
      return <Badge variant="danger">Admin</Badge>;
    } else {
      return <Badge variant="info">Teacher</Badge>;
    }
  };

  const getUserActions = (user: StaffUser) => {
    if (user.role === "teacher") {
      // Teachers: manage the roster link, upgrade, or delete
      return (
        <>
          {user.teacherId ? (
            <DropdownMenuItem
              onClick={() => handleUnlink(user)}
              disabled={linkMutation.isPending}
              className="cursor-pointer"
            >
              <Unlink className="mr-2 text-muted-foreground" />
              Unlink teacher record
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onClick={() => handleOpenLink(user)}
              disabled={linkMutation.isPending}
              className="cursor-pointer"
            >
              <Link2 className="mr-2 text-primary" />
              Link to teacher…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => handleRoleChange(user.id, "admin")}
            disabled={roleMutation.isPending}
            className="cursor-pointer"
          >
            <Crown className="mr-2 text-warning" />
            Upgrade to Admin
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => handleDelete(user)}
            className="cursor-pointer text-destructive"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Delete
          </DropdownMenuItem>
        </>
      );
    }

    // Admins cannot be demoted — no actions for admin accounts.
    return null;
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-12">
          <Loader variant="skeleton" shape="users" className="max-w-none" />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {showHeader && <PageHeader description="Manage all users in the system" />}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 justify-between">
            <span className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              All Users
            </span>
            <Button size="sm" onClick={() => setIsCreateOpen(true)}>
              <Plus className="h-4 w-4 mr-1" />
              Create User
            </Button>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {users.length === 0 ? (
            <EmptyState bare icon={Users} title="No users found" />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {users.map((user) => (
                <div
                  key={user.id}
                  className="flex items-center gap-3 sm:gap-4 rounded-lg border bg-card p-3 sm:p-4 transition-colors hover:bg-card/50"
                >
                  {/* User Avatar */}
                  <Avatar className="h-12 w-12 sm:h-14 sm:w-14 md:h-16 md:w-16 ring-2 ring-muted shrink-0">
                    <AvatarImage
                      src={user.avatar || undefined}
                      alt={user.name}
                    />
                    <AvatarFallback className="text-sm font-semibold bg-primary/10 text-primary">
                      {getInitials(user.name)}
                    </AvatarFallback>
                  </Avatar>

                  {/* User Information */}
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-semibold leading-tight truncate">
                      {user.name}
                    </h3>
                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed truncate">
                      {user.email}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      {getRoleBadge(user.role)}
                      {getStatusBadge()}
                    </div>
                    {user.role === "teacher" && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                        <Link2 className="h-3 w-3 shrink-0" aria-hidden />
                        {user.teacherId ? (
                          <span className="truncate">
                            Linked to {user.teacherName ?? "a teacher record"}
                          </span>
                        ) : (
                          <span className="text-warning">
                            No teacher record linked — sees no classes
                          </span>
                        )}
                      </p>
                    )}
                  </div>

                  {/* Actions Menu */}
                  <div className="shrink-0">
                    {getUserActions(user) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon">
                            <MoreVertical />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40">
                          {getUserActions(user)}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ResponsiveDialog
        open={linkTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setLinkTarget(null);
            setPickedTeacherId("");
          }
        }}
        title="Link to teacher record"
        description={
          <>
            {linkTarget?.name} will only see the classes assigned to the selected teacher record.
          </>
        }
        contentClassName="sm:max-w-md"
      >
        <div className="space-y-2">
          <label htmlFor="link-teacher" className="text-sm font-medium">
            Teacher record
          </label>
          <SearchableSelect
            value={pickedTeacherId || undefined}
            onValueChange={setPickedTeacherId}
            options={linkableTeachers.map((teacher) => ({
              value: teacher.id,
              label: teacher.name + (teacher.email ? ` � ${teacher.email}` : ""),
              keywords: `${teacher.name} ${teacher.email ?? ""}`,
            }))}
            placeholder="Select a teacher"
            searchPlaceholder="Search teachers..."
            emptyText="No teacher found."
            ariaLabel="Teacher record"
            id="link-teacher"
            className="w-full"
          />
          <p className="text-xs text-muted-foreground">
            {linkableTeachers.length === 0
              ? "No free teacher records — create one in the Teachers tab first."
              : "Only records not already linked to another account are offered."}
          </p>
        </div>

        <div className="border-t pt-4 flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setLinkTarget(null);
              setPickedTeacherId("");
            }}
          >
            Cancel
          </Button>
          <Button
            onClick={handleConfirmLink}
            disabled={!pickedTeacherId || linkMutation.isPending}
          >
            {linkMutation.isPending ? "Linking…" : "Link"}
          </Button>
        </div>
      </ResponsiveDialog>

      <ResponsiveDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        title={
          <span className="flex items-center gap-2">
            <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Users className="h-4 w-4" />
            </span>
            <span>Create New User</span>
          </span>
        }
        description="Create a new admin or teacher account. Admins will receive a verification code via email."
        contentClassName="sm:max-w-md"
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="create-name">Name</Label>
            <Input
              id="create-name"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder="Full name"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="create-email">Email</Label>
            <Input
              id="create-email"
              type="email"
              value={createEmail}
              onChange={(e) => setCreateEmail(e.target.value)}
              placeholder="email@example.com"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="create-role">Role</Label>
            <Select value={createRole} onValueChange={(v) => setCreateRole(v as "admin" | "teacher")}>
              <SelectTrigger id="create-role">
                <SelectValue placeholder="Select role" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="teacher">Teacher</SelectItem>
              </SelectContent>
            </Select>
            {createRole === "teacher" && (
              <p className="text-xs text-muted-foreground">
                Teacher must already exist in the Teachers tab with this email.
              </p>
            )}
          </div>
        </div>

        <div className="border-t pt-4 flex justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setIsCreateOpen(false);
              setCreateName("");
              setCreateEmail("");
              setCreateRole("admin");
            }}
          >
            Cancel
          </Button>
          <Button
            onClick={handleCreateUser}
            disabled={!createName.trim() || !createEmail.trim() || createUserMutation.isPending}
          >
            {createUserMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Creating...
              </>
            ) : (
              "Create"
            )}
          </Button>
        </div>
      </ResponsiveDialog>

      <DeleteConfirmationModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={confirmDelete}
        title="Delete User"
        description={`Are you sure you want to delete ${selectedUser?.name}? This action cannot be undone and will also remove all associated data.`}
        isDeleting={isDeleting}
      />
    </div>
  );
}

