"use client";

import { useQuery } from "@tanstack/react-query";

/**
 * A user account as returned by GET /api/users — a person who can sign in,
 * with their role and approval state. Distinct from a teacher record
 * (`useTeachers`): an account may exist without one and vice versa. The Staff
 * page presents both as sections.
 */
export interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  isApproved: boolean; // Computed from status for backward compatibility
  avatar?: string;
  createdAt: string;
  /**
   * Roster record this account is linked to (`users.teacherId`) and its
   * display name. Null for admins and for teacher accounts that have not
   * been linked yet — an unlinked teacher sees no classes, so admins need
   * this surfaced on the Staff page.
   */
  teacherId?: string | null;
  teacherName?: string | null;
}

/**
 * Shared react-query hook for the accounts list (cached under
 * ["/api/users"]). Used by the Staff page's Accounts section and by the
 * section itself, so the tab counts and the list are one request.
 */
export function useUsers() {
  return useQuery<StaffUser[], Error, StaffUser[]>({
    queryKey: ["/api/users"],
    queryFn: async () => {
      const res = await fetch("/api/users");
      if (!res.ok) throw new Error("Failed to fetch users");
      const data = await res.json() as Array<StaffUser & { status: string }>;
      // Transform status to isApproved for backward compatibility
      return data.map((user) => ({
        ...user,
        isApproved: user.status === "active",
      }));
    },
    initialData: [] as StaffUser[],
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });
}