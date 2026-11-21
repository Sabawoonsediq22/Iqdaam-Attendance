"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertStudentSchema } from "@/lib/schema";
import { toast } from "sonner";
import type { Student, InsertStudent } from "@/lib/schema";
import { useQueryClient } from "@tanstack/react-query";
import { humanizeError } from "@/lib/humanizeError";
import ImageUploader from "./ImageUploader";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Loader2, Edit, Info } from "lucide-react";
import { cn } from "@/lib/utils";

interface EditStudentModalProps {
  student: Student | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function EditStudentModal({
  student,
  isOpen,
  onClose,
  onSuccess,
}: EditStudentModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string>("");
  const queryClient = useQueryClient();

  const form = useForm<InsertStudent>({
    resolver: zodResolver(insertStudentSchema),
    defaultValues: {
      studentId: "",
      name: "",
      gender: "",
      email: "",
      fatherName: "",
      phone: "",
      avatar: "",
    },
  });

  // Update form when student changes
  useEffect(() => {
    if (student) {
      form.reset({
        studentId: student.studentId || "",
        name: student.name,
        gender: student.gender,
        email: student.email || "",
        fatherName: student.fatherName,
        phone: student.phone || "",
        avatar: student.avatar || "",
      });
      setAvatarUrl(student.avatar || "");
      setCapturedFile(null); // Reset captured file when student changes
    }
  }, [student, form]);

  const onSubmit = async (data: InsertStudent) => {
    if (!student) return;

    setIsSubmitting(true);
    try {
      let finalAvatarUrl = avatarUrl;

      // If there's an existing avatar and a new file is captured, delete the old one
      if (student.avatar && capturedFile) {
        try {
          const urlParts = student.avatar.split("/");
          const fileKey = urlParts[urlParts.length - 1];
          if (fileKey) {
            const deleteResponse = await fetch("/api/delete-avatar", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ fileKey }),
            });
            if (deleteResponse.ok) {
              console.log(`Deleted old avatar file: ${fileKey}`);
            } else {
              console.error("Failed to delete old avatar");
            }
          }
        } catch (error) {
          console.error("Failed to delete old avatar:", error);
          // Continue with upload
        }
      }

      // If there's a captured file, upload it
      if (capturedFile) {
        try {
          const formData = new FormData();
          formData.append("file", capturedFile);
          const uploadResponse = await fetch("/api/upload-avatar", {
            method: "POST",
            body: formData,
          });
          if (!uploadResponse.ok) {
            const error = await uploadResponse.json();
            throw new Error(error.error || "Failed to upload avatar");
          }
          const uploadData = await uploadResponse.json();
          finalAvatarUrl = uploadData.url;
        } catch (error) {
          console.error("Failed to upload new avatar:", error);
          throw new Error("Failed to upload avatar");
        }
      }

      const updateData = { ...data, avatar: finalAvatarUrl };

      const response = await fetch(`/api/students/${student.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(updateData),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update student");
      }

      await queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/students"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      await queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success("Student updated successfully");

      onClose();
      onSuccess();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!student) return null;

  return (
    <ResponsiveDialog
      open={isOpen}
      onOpenChange={(open) => !open && onClose()}
      title={
        <span className="flex items-center gap-2">
          <span
            aria-hidden
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
          >
            <Edit className="h-4 w-4" />
          </span>
          <span>Edit Student</span>
        </span>
      }
      description="Update the student's personal details and contact information."
      contentClassName="sm:max-w-xl"
    >
      {/* Edit form dialog: standard width scale (sm:max-w-xl) */}
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="border bg-muted/30 p-4 rounded shadow">
            <div className="space-y-4">
              <FormField
                control={form.control}
                name="avatar"
                render={() => (
                  <FormItem>
                    <div className="rounded-lg border bg-background p-3">
                      <p className="mb-2 text-sm font-medium">
                        Profile photo{" "}
                        <span className="font-normal text-muted-foreground">
                          (optional)
                        </span>
                      </p>
                      <ImageUploader
                        mode="deferred"
                        subject="student"
                        onCrop={(file) => {
                          setCapturedFile(file);
                          // Don't set the field value yet - we'll do it during submission
                        }}
                      />
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="studentId"
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center gap-2">
                      <FormLabel>Student ID</FormLabel>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Info
                            aria-label="About student ID"
                            className="h-4 w-4 cursor-pointer text-muted-foreground"
                          />
                        </PopoverTrigger>
                        <PopoverContent className="max-w-[200px] whitespace-normal sm:max-w-[300px]">
                          <p>
                            The student ID is generated by the system when the
                            student is saved — unique, easy to read (e.g.,
                            STU-4K7P2QX) and never edited afterwards.
                          </p>
                        </PopoverContent>
                      </Popover>
                    </div>

                    <FormControl>
                      <Input
                        placeholder="Assigned automatically when you save"
                        {...field}
                        value={field.value || ""}
                        disabled
                        aria-describedby="student-id-help"
                      />
                    </FormControl>
                    <p id="student-id-help" className="text-xs text-muted-foreground">
                      Created by the system in the format STU-XXXXXX — read-only
                      here.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Name *</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter student name"
                        {...field}
                        value={field.value || ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="fatherName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Father&apos;s Name *</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter father's name"
                        {...field}
                        value={field.value || ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="gender"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Gender *</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value}
                    >
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue placeholder="Select gender" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Male">Male</SelectItem>
                        <SelectItem value="Female">Female</SelectItem>
                        <SelectItem value="Other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Phone (optional)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter phone number"
                        {...field}
                        value={field.value || ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email (optional)</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder="Enter email"
                        {...field}
                        value={field.value || ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </div>

          <DialogFooter className="border-t pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto"
            >
              {isSubmitting && <Loader2 className="animate-spin" />}
              {isSubmitting ? "Updating..." : "Update Student"}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
