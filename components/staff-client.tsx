"use client";

import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/page-header";
import OfflineIndicator from "@/components/OfflineIndicator";
import TeachersClient from "@/components/teachers-client";
import UsersClient from "@/components/users-client";
import { TeacherFormDialog } from "@/components/teacher-form-dialog";
import { useTeachers } from "@/hooks/use-teachers";
import { useUsers } from "@/hooks/use-users";
import { GraduationCap, Plus, UserCheck } from "lucide-react";

type StaffTab = "teachers" | "accounts";

/** Small pill showing a section's row count. */
function TabCount({ children }: { children: ReactNode }) {
  return (
    <span className="ml-1 rounded-full bg-muted px-1.5 py-0.5 text-xs font-normal tabular-nums">
      {children}
    </span>
  );
}

/**
 * Staff — the single place admins manage people.
 *
 * Two sections, deliberately kept as two *data* sets:
 *   - Teachers: roster records that classes are assigned to. A teacher may
 *     exist here without ever signing in.
 *   - Accounts: who can sign in and with which role. An account may exist
 *     without being linked to a teacher record (an admin).
 *
 * Both sections render their own cards, filters and dialogs unchanged; this
 * component only adds the section switcher and the one shared page header.
 */
export default function StaffClient() {
  const searchParams = useSearchParams();
  // `?tab=` lets /users and /teachers deep-link straight to a section.
  const [tab, setTab] = useState<StaffTab>(
    () => (searchParams.get("tab") === "accounts" ? "accounts" : "teachers")
  );

  // Both sections fetch these too — react-query dedupes by key, so the tab
  // counts and the lists below are a single request each.
  const { data: teachers = [] } = useTeachers();
  const { data: users = [] } = useUsers();

  const pendingCount = users.filter((user) => !user.isApproved).length;

  const handleTabChange = (value: string) => {
    const next = value as StaffTab;
    setTab(next);
    // Shallow URL update: refresh and shared links keep the open section
    // without a server round-trip (replaceState adds no history entry).
    if (typeof window !== "undefined") {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}?tab=${next}`
      );
    }
  };

  const newTeacherButton = (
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
      <OfflineIndicator />

      <PageHeader
        description="Teachers and the accounts that sign in to the app, managed side by side."
        actions={tab === "teachers" ? newTeacherButton : undefined}
      />

      <Tabs value={tab} onValueChange={handleTabChange}>
        <TabsList className="h-auto w-full justify-start sm:w-auto">
          <TabsTrigger value="teachers" className="gap-2 py-2">
            <GraduationCap className="h-4 w-4" />
            Teachers
            <TabCount>{teachers.length}</TabCount>
          </TabsTrigger>
          <TabsTrigger value="accounts" className="gap-2 py-2">
            <UserCheck className="h-4 w-4" />
            Accounts
            <TabCount>{users.length}</TabCount>
            {pendingCount > 0 && (
              <span className="ml-1 rounded-full bg-warning/15 px-1.5 py-0.5 text-xs font-normal text-warning">
                {pendingCount} pending
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="teachers" className="mt-4">
          <TeachersClient showHeader={false} />
        </TabsContent>
        <TabsContent value="accounts" className="mt-4">
          <UsersClient showHeader={false} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
