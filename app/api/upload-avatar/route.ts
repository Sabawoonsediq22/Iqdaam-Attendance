import { NextRequest, NextResponse } from "next/server";
import { UTApi } from "uploadthing/server";
import { auth } from "@/lib/auth";

export async function POST(request: NextRequest) {
  try {
    // Self-service photo upload: any signed-in user may upload their own
    // avatar, but anonymous uploads are rejected (pre-existing gap closed
    // during expense-module hardening).
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get("file") as File;

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    // Without an UploadThing token every upload fails inside the SDK — say
    // so up front instead of a bare 500 the UI can only call "unexpected".
    if (!process.env.UPLOADTHING_TOKEN) {
      return NextResponse.json(
        {
          error:
            "Photo upload isn't configured on this server yet (missing UPLOADTHING_TOKEN)",
        },
        { status: 503 }
      );
    }

    const utapi = new UTApi();
    const uploadResult = await utapi.uploadFiles([file]);

    if (!uploadResult || !uploadResult[0] || uploadResult[0].error || !uploadResult[0].data) {
      return NextResponse.json({ error: "Upload failed" }, { status: 500 });
    }

    return NextResponse.json({ url: uploadResult[0].data.url });
  } catch (error) {
    console.error("Upload error:", error);
    // Without an UploadThing token the SDK fails on every call — say so
    // instead of returning a bare 500 the UI can only call "unexpected".
    if (!process.env.UPLOADTHING_TOKEN) {
      return NextResponse.json(
        {
          error:
            "Photo upload isn't configured on this server yet (missing UPLOADTHING_TOKEN)",
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: "Photo upload failed. Please try again." },
      { status: 500 }
    );
  }
}