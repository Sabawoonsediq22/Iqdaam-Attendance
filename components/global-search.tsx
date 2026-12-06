"use client";

import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Banknote,
  Bell,
  BookOpen,
  CheckCircle,
  ClipboardCheck,
  DollarSign,
  FileText,
  LayoutDashboard,
  LibraryBig,
  Search,
  Settings,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  EMPTY_GLOBAL_SEARCH,
  useGlobalSearch,
} from "@/hooks/use-global-search";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ClassPickerDialog } from "@/components/class-picker-dialog";
import { CollectPaymentDialog } from "@/components/collect-payment-dialog";
import type { ClassWithTeacher } from "@/lib/schema";
import { cn, getInitials, getStudentAvatarSrc } from "@/lib/utils";

interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  keywords?: string[];
}

// Every admin destination. These double as quick navigation when the palette
// is empty and as extra matches once the user starts typing.
const NAV_ITEMS: NavItem[] = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: LayoutDashboard,
    keywords: ["home", "overview", "stats"],
  },
  {
    title: "Classes",
    href: "/classes",
    icon: BookOpen,
    keywords: ["course", "schedule", "timetable"],
  },
  {
    title: "Programs",
    href: "/programs",
    icon: LibraryBig,
    keywords: ["course", "department"],
  },
  {
    title: "Staff",
    href: "/staff",
    icon: UserCheck,
    keywords: ["teachers", "accounts", "team"],
  },
  {
    title: "Students",
    href: "/students",
    icon: Users,
    keywords: ["enrollment", "pupils"],
  },
  {
    title: "Examinations",
    href: "/exams",
    icon: ClipboardCheck,
    keywords: ["exams", "tests", "marks", "results"],
  },
  {
    title: "Fees",
    href: "/fees",
    icon: DollarSign,
    keywords: ["payments", "receipts", "money"],
  },
  {
    title: "Expenses",
    href: "/expenses",
    icon: Wallet,
    keywords: ["spending", "costs", "money"],
  },
  {
    title: "Reports",
    href: "/reports",
    icon: FileText,
    keywords: ["analytics", "summary"],
  },
  {
    title: "Notifications",
    href: "/notifications",
    icon: Bell,
    keywords: ["alerts", "inbox"],
  },
  {
    title: "Settings",
    href: "/settings",
    icon: Settings,
    keywords: ["preferences", "profile"],
  },
];

const COMMAND_CLASSES =
  "[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-group]]:px-2 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5";

function useDebouncedValue<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}

function matchesNav(item: NavItem, query: string) {
  const haystack = `${item.title} ${(item.keywords ?? []).join(" ")}`.toLowerCase();
  return haystack.includes(query.toLowerCase());
}

const subscribeNoop = () => () => {};
const getIsMac = () =>
  typeof navigator !== "undefined" &&
  /mac|iphone|ipad|ipod/i.test(navigator.platform);
const getIsMacServer = () => false;

/** Detect the platform without an effect, so SSR and hydration stay stable. */
function useIsMac() {
  return useSyncExternalStore(subscribeNoop, getIsMac, getIsMacServer);
}

const PALETTE_DESCRIPTION =
  "Search students, teachers, classes and programs, or jump to a page.";

interface GlobalSearchProps {
  /** Only admins have the pages/records this palette can reach. */
  role?: string | null;
}

/**
 * Top-bar command palette (⌘K / Ctrl+K).
 *
 * Complements the per-page filter inputs: this one *finds and navigates* to a
 * record or page, while a page's own search keeps filtering the list in view.
 *
 * Rendered as a compact dialog on desktop and a bottom drawer on mobile, so it
 * matches the responsive modal behaviour used everywhere else in the app.
 */
export function GlobalSearch({ role }: GlobalSearchProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Record actions launched from the palette (they open their own surface).
  const [classPickerOpen, setClassPickerOpen] = useState(false);
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectStudentId, setCollectStudentId] = useState<string | null>(null);
  const isMac = useIsMac();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const inputRef = useRef<HTMLInputElement>(null);

  const debouncedQuery = useDebouncedValue(query, 200);
  const trimmed = debouncedQuery.trim();
  const showRecords = trimmed.length >= 2;

  const { data, isFetching } = useGlobalSearch(debouncedQuery);
  const results = data ?? EMPTY_GLOBAL_SEARCH;

  // Loaded only when the class picker opens; the palette itself never needs
  // the full roster.
  const { data: allClasses = [] } = useQuery<ClassWithTeacher[]>({
    queryKey: ["/api/classes"],
    enabled: classPickerOpen,
  });

  // ⌘K / Ctrl+K toggles the palette from anywhere in the dashboard. Clearing
  // the query here (and in the handlers below) keeps resets event-driven —
  // no setState inside an effect.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setQuery("");
        setOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navItems = useMemo(
    () => (trimmed ? NAV_ITEMS.filter((item) => matchesNav(item, trimmed)) : NAV_ITEMS),
    [trimmed]
  );

  if (role !== "admin") return null;

  const openPalette = () => {
    setQuery("");
    setOpen(true);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) setQuery("");
    setOpen(next);
  };

  const go = (href: string) => {
    setQuery("");
    setOpen(false);
    router.push(href);
  };

  const openClassPicker = () => {
    setQuery("");
    setOpen(false);
    setClassPickerOpen(true);
  };

  const openCollect = (studentId: string | null = null) => {
    setQuery("");
    setOpen(false);
    setCollectStudentId(studentId);
    setCollectOpen(true);
  };

  // Focus the search field as soon as the surface mounts. This matters on
  // mobile, where the drawer's close button otherwise wins the auto-focus.
  const focusInput = (event: Event) => {
    event.preventDefault();
    inputRef.current?.focus();
  };

  const renderNavGroup = () => (
    <CommandGroup heading="Go to">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <CommandItem
            key={item.href}
            value={`nav-${item.href}`}
            onSelect={() => go(item.href)}
            className="gap-3"
          >
            <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
            <span>{item.title}</span>
          </CommandItem>
        );
      })}
    </CommandGroup>
  );

  const renderActionGroup = () => (
    <CommandGroup heading="Actions">
      <CommandItem
        value="action-take-attendance"
        onSelect={openClassPicker}
        className="gap-3"
      >
        <CheckCircle className="h-4 w-4 text-success" aria-hidden />
        <span>Take attendance…</span>
      </CommandItem>
      <CommandItem
        value="action-collect-payment"
        onSelect={() => openCollect()}
        className="gap-3"
      >
        <Banknote className="h-4 w-4 text-primary" aria-hidden />
        <span>Collect payment…</span>
      </CommandItem>
    </CommandGroup>
  );

  const palette = (
    <Command shouldFilter={false} className={COMMAND_CLASSES}>
      <CommandInput
        ref={inputRef}
        value={query}
        onValueChange={setQuery}
        placeholder="Search students, teachers, classes, programs…"
      />

      <CommandList>
        {showRecords ? (
          <>
            {results.students.length > 0 && (
              <CommandGroup heading="Students">
                {results.students.map((student) => (
                  <Fragment key={student.id}>
                    <CommandItem
                      value={`student-${student.id}`}
                      onSelect={() => go(`/students/${student.id}`)}
                      className="gap-3"
                    >
                      <Avatar className="h-8 w-8">
                        <AvatarImage
                          src={getStudentAvatarSrc(student.avatar, student.gender)}
                          alt=""
                        />
                        <AvatarFallback className="text-xs">
                          {getInitials(student.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{student.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {student.studentId ? `${student.studentId} · ` : ""}
                          {student.fatherName}
                        </p>
                      </div>
                    </CommandItem>
                    <CommandItem
                      value={`collect-${student.id}`}
                      onSelect={() => openCollect(student.id)}
                      className="gap-3"
                    >
                      <Banknote
                        className="h-4 w-4 text-primary"
                        aria-hidden
                      />
                      <span className="truncate">
                        Collect payment · {student.name}
                      </span>
                    </CommandItem>
                  </Fragment>
                ))}
              </CommandGroup>
            )}

            {results.teachers.length > 0 && (
              <CommandGroup heading="Teachers">
                {results.teachers.map((teacher) => (
                  <CommandItem
                    key={teacher.id}
                    value={`teacher-${teacher.id}`}
                    onSelect={() => go(`/teachers/${teacher.id}`)}
                    className="gap-3"
                  >
                    <Avatar className="h-8 w-8">
                      <AvatarImage src={teacher.avatar ?? undefined} alt="" />
                      <AvatarFallback className="text-xs">
                        {getInitials(teacher.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{teacher.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {teacher.specialization || teacher.email || "Teacher"}
                      </p>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {results.classes.length > 0 && (
              <CommandGroup heading="Classes">
                {results.classes.map((cls) => (
                  <Fragment key={cls.id}>
                    <CommandItem
                      value={`class-${cls.id}`}
                      onSelect={() =>
                        go(`/classes?q=${encodeURIComponent(cls.name)}`)
                      }
                      className="gap-3"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                        <BookOpen className="h-4 w-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{cls.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {cls.time}
                          {cls.endTime ? ` – ${cls.endTime}` : ""} · {cls.teacher}
                        </p>
                      </div>
                    </CommandItem>
                    <CommandItem
                      value={`attendance-${cls.id}`}
                      onSelect={() => go(`/attendance?classId=${cls.id}`)}
                      className="gap-3"
                    >
                      <CheckCircle
                        className="h-4 w-4 text-success"
                        aria-hidden
                      />
                      <span className="truncate">
                        Take attendance · {cls.name}
                      </span>
                    </CommandItem>
                  </Fragment>
                ))}
              </CommandGroup>
            )}

            {results.programs.length > 0 && (
              <CommandGroup heading="Programs">
                {results.programs.map((program) => (
                  <CommandItem
                    key={program.id}
                    value={`program-${program.id}`}
                    onSelect={() => go("/programs")}
                    className="gap-3"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <LibraryBig className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{program.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {program.description || "Program"}
                      </p>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            <CommandEmpty>
              {isFetching ? "Searching…" : "No results found."}
            </CommandEmpty>

            {navItems.length > 0 && (
              <>
                <CommandSeparator />
                {renderNavGroup()}
              </>
            )}

            <CommandSeparator />
            {renderActionGroup()}
          </>
        ) : (
          <>
            {renderActionGroup()}
            <CommandSeparator />
            {renderNavGroup()}
          </>
        )}
      </CommandList>
    </Command>
  );

  return (
    <>
      <button
        type="button"
        onClick={openPalette}
        aria-label="Open global search"
        className={cn(
          "flex h-9 items-center gap-2 rounded-md border border-border bg-muted/40 px-2.5 text-sm text-muted-foreground transition-colors",
          "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "sm:w-48 lg:w-64"
        )}
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <span className="hidden flex-1 truncate text-left sm:block">Search…</span>
        <kbd className="hidden items-center rounded border bg-background px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground lg:inline-flex">
          {isMac ? "⌘" : "Ctrl"} K
        </kbd>
      </button>

      {isDesktop ? (
        <Dialog open={open} onOpenChange={handleOpenChange}>
          <DialogContent
            className="overflow-hidden p-0 shadow-lg sm:max-w-xl"
            onOpenAutoFocus={focusInput}
          >
            <DialogTitle className="sr-only">Global search</DialogTitle>
            <DialogDescription className="sr-only">
              {PALETTE_DESCRIPTION}
            </DialogDescription>
            {palette}
          </DialogContent>
        </Dialog>
      ) : (
        <Drawer open={open} onOpenChange={handleOpenChange}>
          <DrawerContent
            className="max-h-[90dvh]"
            onOpenAutoFocus={focusInput}
          >
            <DrawerTitle className="sr-only">Global search</DrawerTitle>
            <DrawerDescription className="sr-only">
              {PALETTE_DESCRIPTION}
            </DrawerDescription>
            <div className="min-h-0 pb-2">{palette}</div>
          </DrawerContent>
        </Drawer>
      )}

      <ClassPickerDialog
        open={classPickerOpen}
        onOpenChange={setClassPickerOpen}
        classes={allClasses}
        onSelect={(classId) => go(`/attendance?classId=${classId}`)}
      />

      <CollectPaymentDialog
        open={collectOpen}
        onOpenChange={setCollectOpen}
        studentId={collectStudentId}
      />
    </>
  );
}
