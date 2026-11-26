import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import DashboardClient from "./dashboard-client";

interface ExtendedUser {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  image?: string;
}

export default async function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await auth();

  if (!session) {
    redirect('/auth');
  }

  const userStatus = (session.user as ExtendedUser)?.status ?? "active";
  if (userStatus !== "active") {
    redirect('/auth');
  }

  const sessionWithExpires = {
    ...session,
    expires: "2025-12-31T23:59:59.999Z", // Far future date
  };

  return <DashboardClient session={sessionWithExpires}>{children}</DashboardClient>;
}