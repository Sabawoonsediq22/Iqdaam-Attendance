import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Up to two uppercase initials for an avatar fallback, e.g. "John Smith" → "JS". */
export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

export function getStudentAvatarSrc(avatar: string | null, gender: string | null | undefined): string | undefined {
  if (avatar) {
    return avatar;
  }
  // Return default avatar based on gender
  if (gender && gender.toLowerCase() === 'male') {
    return '/default-male.jpeg';
  } else if (gender && gender.toLowerCase() === 'female') {
    return '/default-female.jpeg';
  }
  // Fallback to male if gender is not recognized or null/undefined
  return '/default-male.jpeg';
}

/** Format amount in Afghan Afghani for receipts and fee displays. */
export function formatAFN(value: string | number | null | undefined): string {
  const amount = typeof value === "number" ? value : parseFloat(value || "0");
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${safe.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} AFN`;
}

export function formatReceiptDate(date: Date | string | null | undefined): string {
  if (!date) return "-";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}