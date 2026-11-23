export const revalidate = 0;
export const dynamic = "force-dynamic";

import { Suspense } from "react";
import StaffClient from "@/components/staff-client";

// Staff reads `?tab=` to open a deep-linked section, which requires a
// Suspense boundary around useSearchParams.
export default function StaffPage() {
  return (
    <Suspense fallback={null}>
      <StaffClient />
    </Suspense>
  );
}
