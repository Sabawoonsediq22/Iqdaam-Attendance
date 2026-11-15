import { ExamDetailClient } from "@/components/exams/exam-detail-client";

export const revalidate = 0;
export const dynamic = "force-dynamic";

export default function ExamDetailPage() {
  return <ExamDetailClient />;
}
