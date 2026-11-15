import { ExamsClient } from "@/components/exams/exams-client";

export const revalidate = 0;
export const dynamic = "force-dynamic";

export default function ExamsPage() {
  return <ExamsClient />;
}
