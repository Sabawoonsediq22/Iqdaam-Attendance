"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader } from "@/components/loader";
import { EmptyState } from "@/components/empty-state";
import { useExamTypes } from "@/hooks/use-exam-types";
import { useExamRooms } from "@/hooks/use-exam-rooms";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import {
  BookOpenCheck,
  Check,
  DoorOpen,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";

interface ExamSetupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Manages the two examination reference tables — exam types and exam rooms —
 * from one dialog opened by the "+" next to the type selector and from the
 * exams toolbar. Both follow the category-manager rules: create, rename,
 * activate/deactivate, and delete only when unused (the API enforces this).
 */
export function ExamSetupDialog({ open, onOpenChange }: ExamSetupDialogProps) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Exam Setup"
      description="Exam types and examination rooms. Records still in use can be deactivated but not deleted."
      contentClassName="sm:max-w-xl"
    >
      <Tabs defaultValue="types">
        <TabsList className="w-full">
          <TabsTrigger value="types" className="flex-1">
            Exam Types
          </TabsTrigger>
          <TabsTrigger value="rooms" className="flex-1">
            Exam Rooms
          </TabsTrigger>
        </TabsList>
        <TabsContent value="types">
          <ExamTypesManager />
        </TabsContent>
        <TabsContent value="rooms">
          <ExamRoomsManager />
        </TabsContent>
      </Tabs>
    </ResponsiveDialog>
  );
}

/* ── Exam types ────────────────────────────────────────────────────────── */

function ExamTypesManager() {
  const { data: types = [], isLoading } = useExamTypes();
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const invalidateTypes = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/exam-types"] });
  };

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/exam-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create exam type");
      setNewName("");
      toast.success("Exam type added");
      invalidateTypes();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (id: string, isActive: boolean) => {
    setSavingId(id);
    try {
      const res = await fetch(`/api/exam-types/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update exam type");
      toast.success(isActive ? "Exam type activated" : "Exam type deactivated");
      invalidateTypes();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSavingId(null);
    }
  };

  const handleRename = async (id: string) => {
    if (!editName.trim()) return;
    setSavingId(id);
    try {
      const res = await fetch(`/api/exam-types/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to rename exam type");
      setEditingId(null);
      toast.success("Exam type renamed");
      invalidateTypes();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setSavingId(id);
    try {
      const res = await fetch(`/api/exam-types/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to delete exam type");
      }
      toast.success("Exam type deleted");
      invalidateTypes();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4 pt-4">
      <div className="flex items-center gap-2">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New exam type (e.g. Midterm)"
          maxLength={100}
          onKeyDown={(e) => e.key === "Enter" && handleCreate()}
        />
        <Button
          size="sm"
          onClick={handleCreate}
          disabled={creating || newName.trim().length < 2}
        >
          <Plus className="h-4 w-4" />
          Add
        </Button>
      </div>

      {isLoading ? (
        <Loader variant="skeleton" shape="exam-setup" className="max-w-none" />
      ) : types.length === 0 ? (
        <EmptyState
          icon={BookOpenCheck}
          title="No exam types yet"
          description="Add your first exam type above."
        />
      ) : (
        <ul className="divide-y rounded-lg border">
          {types.map((type) => (
            <li
              key={type.id}
              className="flex items-center justify-between gap-2 px-3 py-2.5"
            >
              {editingId === type.id ? (
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={100}
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleRename(type.id);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Save name"
                    disabled={savingId === type.id}
                    onClick={() => handleRename(type.id)}
                  >
                    <Check className="h-4 w-4 text-success" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Cancel rename"
                    onClick={() => setEditingId(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={
                        "truncate text-sm " +
                        (type.isActive ? "" : "text-muted-foreground")
                      }
                    >
                      {type.name}
                    </span>
                    <Badge variant="secondary" className="shrink-0">
                      {type.examCount}
                    </Badge>
                    {!type.isActive && (
                      <Badge variant="outline" className="shrink-0">
                        Inactive
                      </Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Rename ${type.name}`}
                      onClick={() => {
                        setEditingId(type.id);
                        setEditName(type.name);
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete ${type.name}`}
                      disabled={type.examCount > 0 || savingId === type.id}
                      title={
                        type.examCount > 0
                          ? "Deactivate instead — this type has exams"
                          : "Delete exam type"
                      }
                      onClick={() => handleDelete(type.id)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                    <Switch
                      checked={type.isActive}
                      disabled={savingId === type.id}
                      aria-label={
                        type.isActive
                          ? `Deactivate ${type.name}`
                          : `Activate ${type.name}`
                      }
                      onCheckedChange={(checked) =>
                        handleToggleActive(type.id, checked)
                      }
                    />
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ── Exam rooms ────────────────────────────────────────────────────────── */

function ExamRoomsManager() {
  const { data: rooms = [], isLoading } = useExamRooms();
  const [newName, setNewName] = useState("");
  const [newCapacity, setNewCapacity] = useState("");
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editCapacity, setEditCapacity] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const invalidateRooms = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/exam-rooms"] });
  };

  const handleCreate = async () => {
    const capacity = parseInt(newCapacity, 10);
    if (!newName.trim() || Number.isNaN(capacity)) return;
    setCreating(true);
    try {
      const res = await fetch("/api/exam-rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim(), capacity }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create room");
      setNewName("");
      setNewCapacity("");
      toast.success("Room added");
      invalidateRooms();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (id: string, isActive: boolean) => {
    setSavingId(id);
    try {
      const res = await fetch(`/api/exam-rooms/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update room");
      toast.success(isActive ? "Room activated" : "Room deactivated");
      invalidateRooms();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveEdit = async (id: string) => {
    const capacity = parseInt(editCapacity, 10);
    if (!editName.trim() || Number.isNaN(capacity)) return;
    setSavingId(id);
    try {
      const res = await fetch(`/api/exam-rooms/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName.trim(), capacity }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update room");
      setEditingId(null);
      toast.success("Room updated");
      invalidateRooms();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setSavingId(id);
    try {
      const res = await fetch(`/api/exam-rooms/${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to delete room");
      }
      toast.success("Room deleted");
      invalidateRooms();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4 pt-4">
      <div className="flex items-center gap-2">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Room name (e.g. Room 101)"
          maxLength={100}
          className="flex-1"
          onKeyDown={(e) => e.key === "Enter" && handleCreate()}
        />
        <Input
          type="number"
          min="1"
          value={newCapacity}
          onChange={(e) => setNewCapacity(e.target.value)}
          placeholder="Seats"
          className="w-24"
        />
        <Button
          size="sm"
          onClick={handleCreate}
          disabled={creating || newName.trim().length < 1 || !newCapacity}
        >
          <Plus className="h-4 w-4" />
          Add
        </Button>
      </div>

      {isLoading ? (
        <Loader variant="skeleton" shape="exam-setup" className="max-w-none" />
      ) : rooms.length === 0 ? (
        <EmptyState
          icon={DoorOpen}
          title="No rooms yet"
          description="Add your first examination room above with its seating capacity."
        />
      ) : (
        <ul className="divide-y rounded-lg border">
          {rooms.map((room) => (
            <li
              key={room.id}
              className="flex items-center justify-between gap-2 px-3 py-2.5"
            >
              {editingId === room.id ? (
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={100}
                    autoFocus
                    className="flex-1"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveEdit(room.id);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                  />
                  <Input
                    type="number"
                    min="1"
                    value={editCapacity}
                    onChange={(e) => setEditCapacity(e.target.value)}
                    className="w-24"
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Save room"
                    disabled={savingId === room.id}
                    onClick={() => handleSaveEdit(room.id)}
                  >
                    <Check className="h-4 w-4 text-success" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Cancel edit"
                    onClick={() => setEditingId(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={
                        "truncate text-sm " +
                        (room.isActive ? "" : "text-muted-foreground")
                      }
                    >
                      {room.name}
                    </span>
                    <Badge variant="secondary" className="shrink-0">
                      {room.capacity} seats
                    </Badge>
                    {room.sessionCount > 0 && (
                      <Badge variant="outline" className="shrink-0">
                        {room.sessionCount} session{room.sessionCount === 1 ? "" : "s"}
                      </Badge>
                    )}
                    {!room.isActive && (
                      <Badge variant="outline" className="shrink-0">
                        Inactive
                      </Badge>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${room.name}`}
                      onClick={() => {
                        setEditingId(room.id);
                        setEditName(room.name);
                        setEditCapacity(String(room.capacity));
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete ${room.name}`}
                      disabled={room.sessionCount > 0 || savingId === room.id}
                      title={
                        room.sessionCount > 0
                          ? "Deactivate instead — this room has exam sessions"
                          : "Delete room"
                      }
                      onClick={() => handleDelete(room.id)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                    <Switch
                      checked={room.isActive}
                      disabled={savingId === room.id}
                      aria-label={
                        room.isActive
                          ? `Deactivate ${room.name}`
                          : `Activate ${room.name}`
                      }
                      onCheckedChange={(checked) =>
                        handleToggleActive(room.id, checked)
                      }
                    />
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
