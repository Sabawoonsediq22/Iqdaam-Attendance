import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORIES,
  normalizeNotificationCategories,
  notificationCategoryFor,
} from "@/lib/notification-preferences";

describe("normalizeNotificationCategories", () => {
  it("returns the full default map for missing or invalid input", () => {
    expect(normalizeNotificationCategories(undefined)).toEqual(
      DEFAULT_NOTIFICATION_CATEGORIES
    );
    expect(normalizeNotificationCategories(null)).toEqual(
      DEFAULT_NOTIFICATION_CATEGORIES
    );
    expect(normalizeNotificationCategories("attendance")).toEqual(
      DEFAULT_NOTIFICATION_CATEGORIES
    );
    expect(normalizeNotificationCategories([])).toEqual(
      DEFAULT_NOTIFICATION_CATEGORIES
    );
  });

  it("keeps stored booleans and defaults unknown/missing keys to true", () => {
    const normalized = normalizeNotificationCategories({
      fees: false,
      attendance: false,
      madeUpCategory: false,
      students: "no",
    });

    expect(normalized.fees).toBe(false);
    expect(normalized.attendance).toBe(false);
    expect(normalized.students).toBe(true);
    expect(normalized).not.toHaveProperty("madeUpCategory");
    // Every known category is still present so toggles always have a value.
    for (const category of NOTIFICATION_CATEGORIES) {
      expect(typeof normalized[category]).toBe("boolean");
    }
  });
});

describe("notificationCategoryFor", () => {
  it("lets a template override the entity-derived category", () => {
    expect(
      notificationCategoryFor({
        category: "reports",
        entityType: "attendance",
        type: "success",
      })
    ).toBe("reports");
  });

  it("maps entity types to the matching preference category", () => {
    expect(notificationCategoryFor({ entityType: "student" })).toBe("students");
    expect(notificationCategoryFor({ entityType: "class" })).toBe("classes");
    expect(notificationCategoryFor({ entityType: "fee" })).toBe("fees");
    expect(notificationCategoryFor({ entityType: "expense" })).toBe("expenses");
    expect(notificationCategoryFor({ entityType: "exam" })).toBe("exams");
    expect(notificationCategoryFor({ entityType: "teacher" })).toBe("staff");
    expect(notificationCategoryFor({ entityType: "program" })).toBe("programs");
    expect(notificationCategoryFor({ entityType: "user" })).toBe("users");
  });

  it("falls back to the notification type, then to system", () => {
    expect(notificationCategoryFor({ type: "attendance" })).toBe("attendance");
    expect(notificationCategoryFor({ type: "student" })).toBe("students");
    expect(notificationCategoryFor({ type: "fee" })).toBe("fees");
    expect(notificationCategoryFor({ type: "success" })).toBe("system");
    expect(notificationCategoryFor({})).toBe("system");
  });
});
