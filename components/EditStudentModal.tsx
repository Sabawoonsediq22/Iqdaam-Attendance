"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Loader2, Edit } from "lucide-react";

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
      setCapturedFile(null); // Reset captured file when student changes
    }
  }, [student, form]);

  const onSubmit = async (data: InsertStudent) => {
    if (!student) return;

    setIsSubmitting(true);
    try {
      let avatarUrl = data.avatar;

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
          avatarUrl = uploadData.url;
        } catch (error) {
          console.error("Failed to upload new avatar:", error);
          throw new Error("Failed to upload avatar");
        }
      }

      const updateData = { ...data, avatar: avatarUrl };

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
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      {/* Edit form dialog: standard width scale (sm:max-w-xl) */}
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
            >
              <Edit className="h-4 w-4" />
            </span>
            <span>Edit Student</span>
          </DialogTitle>
          <DialogDescription>
            Update the student&apos;s personal details and contact information.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
          <div className="space-y-4 border bg-muted/30 p-4 rounded shadow">
            <FormField
              control={form.control}
              name="studentId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Student ID</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Will be assigned automatically when you save"
                      {...field}
                      value={field.value || ""}
                      disabled
                      aria-describedby="edit-student-id-help"
                    />
                  </FormControl>
                  <p
                    id="edit-student-id-help"
                    className="text-xs text-muted-foreground"
                  >
                    Assigned by the system in the format STU-XXXXXX — read-only
                    and never changed.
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
                  <Select onValueChange={field.onChange} value={field.value}>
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

            <FormField
              control={form.control}
              name="avatar"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Avatar Image (optional)</FormLabel>
                  <FormControl>
                    <ImageUploader
                      mode="deferred"
                      onCrop={(file) => {
                        setCapturedFile(file);
                        const blobUrl = file ? URL.createObjectURL(file) : "";
                        field.onChange(blobUrl);
                      }}
                      onUpload={(url) => {
                        field.onChange(url);
                        if (!url) {
                          setCapturedFile(null);
                        }
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
            <DialogFooter className="border-t pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting && <Loader2 className="animate-spin" />}
                {isSubmitting ? "Updating..." : "Update Student"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
