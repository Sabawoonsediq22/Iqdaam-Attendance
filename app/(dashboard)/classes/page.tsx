export const revalidate = 0;
export const dynamic = "force-dynamic";

import ClassesClient from "@/components/classes-client";

interface ClassesPageProps {
  searchParams: Promise<{ q?: string | string[] }>;
}

export default async function ClassesPage({ searchParams }: ClassesPageProps) {
  const params = await searchParams;
  const raw = Array.isArray(params.q) ? params.q[0] : params.q;
  const initialSearch = typeof raw === "string" ? raw : "";

  // Keying by the initial query makes a palette jump to an already-open
  // Classes page remount with the new filter instead of ignoring the prop.
  return <ClassesClient key={initialSearch} initialSearch={initialSearch} />;
}