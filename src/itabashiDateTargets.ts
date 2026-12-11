import { addExtraSearchDates, getNthWeekdayOfMonth } from "./dateTargets.js";
import type { ItabashiConfig, TargetDate } from "./types.js";

const SATURDAY = 6;
const JST_OFFSET_HOURS = 9;

interface JstDateParts {
  year: number;
  month: number;
  day: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function getJstDateParts(date: Date): JstDateParts {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number.parseInt(parts.find((part) => part.type === type)?.value ?? "", 10);

  return { year: read("year"), month: read("month"), day: read("day") };
}

function releaseAtForMonth(year: number, month: number, config: ItabashiConfig): Date {
  const releaseMonth = new Date(Date.UTC(year, month - 1 - config.bookingReleaseMonthsBefore, 1));
  const releaseYear = releaseMonth.getUTCFullYear();
  const releaseMonthNumber = releaseMonth.getUTCMonth() + 1;
  const releaseDay = releaseMonthNumber === 1 ? config.januaryBookingReleaseDay : config.bookingReleaseDay;
  return new Date(
    Date.UTC(
      releaseYear,
      releaseMonthNumber - 1,
      releaseDay,
      config.bookingReleaseHour - JST_OFFSET_HOURS,
    ),
  );
}

function toTargetDate(date: Date, occurrence: number): TargetDate {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return {
    ymd: `${year}${pad2(month)}${pad2(day)}`,
    isoDate: `${year}-${pad2(month)}-${pad2(day)}`,
    year,
    month,
    day,
    occurrence,
  };
}

export function buildItabashiTargetDates(options: {
  referenceDate?: Date;
  config: ItabashiConfig;
}): TargetDate[] {
  const now = options.referenceDate ?? new Date();
  const jst = getJstDateParts(now);
  const todayYmd = `${jst.year}${pad2(jst.month)}${pad2(jst.day)}`;
  const targets: TargetDate[] = [];

  for (let monthOffset = 0; monthOffset <= options.config.bookingReleaseMonthsBefore; monthOffset += 1) {
    const targetMonth = new Date(jst.year, jst.month - 1 + monthOffset, 1, 12);
    const year = targetMonth.getFullYear();
    const monthIndex = targetMonth.getMonth();
    const month = monthIndex + 1;
    if (now < releaseAtForMonth(year, month, options.config)) {
      continue;
    }

    for (const occurrence of options.config.targetSaturdayOccurrences) {
      const date = getNthWeekdayOfMonth(year, monthIndex, SATURDAY, occurrence);
      if (!date) {
        continue;
      }
      const target = toTargetDate(date, occurrence);
      if (!options.config.includePastDates && target.ymd < todayYmd) {
        continue;
      }
      targets.push(target);
    }
  }

  const todayIso = `${jst.year}-${pad2(jst.month)}-${pad2(jst.day)}`;
  const extra = addExtraSearchDates([], options.config.extraSearchDates ?? [], todayIso).filter(
    (target) => now >= releaseAtForMonth(target.year, target.month, options.config),
  );
  return addExtraSearchDates(targets, extra.map((target) => target.isoDate), todayIso);
}

export const __privateForTests = { releaseAtForMonth };
