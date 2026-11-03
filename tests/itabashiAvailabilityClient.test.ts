import { describe, expect, it } from "vitest";
import { calendarSnapshotsToSlots } from "../src/itabashiAvailabilityClient.js";
import type { ItabashiConfig, TargetDate } from "../src/types.js";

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

const target: TargetDate = {
  ymd: "20261107",
  isoDate: "2026-11-07",
  year: 2026,
  month: 11,
  day: 7,
  occurrence: 1,
};

describe("calendarSnapshotsToSlots", () => {
  it("extracts only available target-date slots before the cutoff", () => {
    const slots = calendarSnapshotsToSlots({
      snapshots: [
        {
          facilityName: "小豆沢野球場 Ａ面（軟式、ナイター設備あり）",
          dateLabels: ["11月7日", "11月8日", "11月9日", "11月10日", "11月11日", "11月12日", "11月13日"],
          slots: [
            { timeLabel: "09:00 ～ 11:00", statusLabels: ["空いています", "予約済みです"] },
            { timeLabel: "11:00 ～ 13:00", statusLabels: ["施設を利用できません"] },
            { timeLabel: "19:00 ～ 21:00", statusLabels: ["空いています"] },
          ],
        },
      ],
      target,
      config,
      pageUrl: "https://example.com/calendar",
      detectedAt: "2026-11-03T00:00:00.000Z",
    });

    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({
      facilityName: "小豆沢野球場 A面",
      startTime: "09:00",
      endTime: "11:00",
      rawReserveValue: "空いています",
    });
  });
});
