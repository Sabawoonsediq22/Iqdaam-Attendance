import { Suspense } from "react";
import ReportsClient from "@/components/reports-client";
import { storage } from "@/lib/storage";
import type { PublicStudent, Class } from "@/lib/schema";

export default async function ReportsPage() {
  const students: PublicStudent[] = await storage.getAllStudents();
  const classes: Class[] = await storage.getAllClasses();

  return (
    <Suspense fallback={null}>
      <ReportsClient students={students} classes={classes} />
    </Suspense>
  );
}
