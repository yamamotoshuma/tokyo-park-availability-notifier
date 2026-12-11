import { describe, expect, it } from "vitest";
import { buildItabashiTargetDates } from "../src/itabashiDateTargets.js";
import type { ItabashiConfig } from "../src/types.js";

const config: ItabashiConfig = {
  enabled: true,
  baseUrl: "https://example.com",
  facilityTypeLabel: "野球場",
  facilityGroupLabel: "野球場（小豆沢、城北、戸田一般）",
  facilityName: "小豆沢野球場",
  purposeLabel: "野球",
  targetSaturdayOccurrences: [1, 3, 5],
  includePastDates: false,
  bookingReleaseMonthsBefore: 2,
  bookingReleaseDay: 5,
  januaryBookingReleaseDay: 6,
  bookingReleaseHour: 9,
  excludeStartingAtOrAfter: "19:00",
  headless: true,
  navigationTimeoutMs: 45_000,
  settleMs: 1_000,
};

describe("buildItabashiTargetDates", () => {
  it("adds a one-off second Saturday but not expired or unreleased dates", () => {
    const targets = buildItabashiTargetDates({
      referenceDate: new Date("2026-12-11T13:00:00+09:00"),
      config: { ...config, extraSearchDates: ["2026-12-12", "2026-12-19", "2026-12-10", "2027-03-13"] },
    }).map((target) => target.isoDate);
    expect(targets.filter((date) => date === "2026-12-12")).toHaveLength(1);
    expect(targets.filter((date) => date === "2026-12-19")).toHaveLength(1);
    expect(targets).not.toContain("2026-12-10");
    expect(targets).not.toContain("2027-03-13");
  });
  it("does not include the month two months ahead before the fifth at 09:00 JST", () => {
    const targets = buildItabashiTargetDates({
      referenceDate: new Date("2026-11-05T08:59:59+09:00"),
      config,
    });

    expect(targets.map((target) => target.isoDate)).toEqual([
      "2026-11-07",
      "2026-11-21",
      "2026-12-05",
      "2026-12-19",
    ]);
  });

  it("includes the month two months ahead from the fifth at 09:00 JST", () => {
    const targets = buildItabashiTargetDates({
      referenceDate: new Date("2026-11-05T09:00:00+09:00"),
      config,
    });

    expect(targets.map((target) => target.isoDate)).toEqual([
      "2026-11-07",
      "2026-11-21",
      "2026-12-05",
      "2026-12-19",
      "2027-01-02",
      "2027-01-16",
      "2027-01-30",
    ]);
  });

  it("uses January sixth at 09:00 JST for March reservations", () => {
    const before = buildItabashiTargetDates({
      referenceDate: new Date("2027-01-06T08:59:59+09:00"),
      config,
    });
    const after = buildItabashiTargetDates({
      referenceDate: new Date("2027-01-06T09:00:00+09:00"),
      config,
    });

    expect(before.some((target) => target.isoDate.startsWith("2027-03"))).toBe(false);
    expect(after.filter((target) => target.isoDate.startsWith("2027-03")).map((target) => target.isoDate)).toEqual([
      "2027-03-06",
      "2027-03-20",
    ]);
  });
});
