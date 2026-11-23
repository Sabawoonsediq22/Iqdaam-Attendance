import { createUploadthing, type FileRouter } from "uploadthing/next";
import { UploadThingError } from "uploadthing/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";

const f = createUploadthing();

export const ourFileRouter = {
  imageUploader: f({ image: { maxFileSize: "4MB", maxFileCount: 1 } })
    .onUploadComplete(async ({ file }) => {
      console.log("Upload complete");
      console.log("file url", file.url);

      return { url: file.url };
    }),
  // Receipt photos / supporting documents for expenses. Images and PDFs
  // only, 4MB each; the client limits submissions to 4 files per expense.
  // Unlike the avatar uploader, this route requires an authenticated admin —
  // financial documents must never be uploadable anonymously.
  expenseReceiptUploader: f({
    image: { maxFileSize: "4MB", maxFileCount: 4 },
    pdf: { maxFileSize: "4MB", maxFileCount: 4 },
  })
    .middleware(async () => {
      const session = await auth();

      if (!session || !(await hasRole(session, ["admin"]))) {
        throw new UploadThingError("Unauthorized");
      }

      return { userId: session.user.id };
    })
    .onUploadComplete(async ({ file, metadata }) => {
      return {
        url: file.url,
        name: file.name,
        size: file.size,
        uploadedBy: metadata.userId,
      };
    }),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;