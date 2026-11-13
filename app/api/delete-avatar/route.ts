import { NextRequest, NextResponse } from "next/server";
import { UTApi } from "uploadthing/server";
import { auth } from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    // Deleting stored files by key is privileged: require a signed-in
    // session (pre-existing unauthenticated gap closed during expense-module
    // hardening).
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { fileKey }: { fileKey: string } = await request.json();

    if (!fileKey) {
      return NextResponse.json({ error: "No file key provided" }, { status: 400 });
    }

    const utapi = new UTApi();
    await utapi.deleteFiles([fileKey]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}