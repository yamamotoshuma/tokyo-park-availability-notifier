import { chromium, type Browser, type Page } from "playwright";
import type { AvailabilitySlot, ItabashiConfig, TargetDate } from "./types.js";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

interface ItabashiCalendarSlotSnapshot {
  timeLabel: string;
  statusLabels: string[];
}

export interface ItabashiCalendarSnapshot {
  facilityName: string;
  dateLabels: string[];
  slots: ItabashiCalendarSlotSnapshot[];
}

function normalizeText(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, " ").trim();
}

function shortFacilityName(value: string): string {
  return normalizeText(value).replace(/\s*[（(].*$/, "");
}

function slotKey(slot: Omit<AvailabilitySlot, "key">): string {
  return [slot.parkName, slot.facilityName, slot.purposeLabel, slot.ymd, slot.startTime, slot.endTime].join("|");
}

function parseTimeRange(value: string): { startTime: string; endTime: string } | null {
  const match = normalizeText(value).match(/(\d{1,2}):(\d{2})\s*[～~〜-]\s*(\d{1,2}):(\d{2})/);
  if (!match) {
    return null;
  }
  return {
    startTime: `${String(Number(match[1])).padStart(2, "0")}:${match[2]}`,
    endTime: `${String(Number(match[3])).padStart(2, "0")}:${match[4]}`,
  };
}

export function calendarSnapshotsToSlots(options: {
  snapshots: ItabashiCalendarSnapshot[];
  target: TargetDate;
  config: ItabashiConfig;
  pageUrl: string;
  detectedAt: string;
}): AvailabilitySlot[] {
  const expectedDate = `${options.target.month}月${options.target.day}日`;
  const slots: AvailabilitySlot[] = [];

  for (const snapshot of options.snapshots) {
    const dateIndex = snapshot.dateLabels.findIndex((label) => normalizeText(label).includes(expectedDate));
    if (dateIndex < 0) {
      continue;
    }

    for (const snapshotSlot of snapshot.slots) {
      const status = normalizeText(snapshotSlot.statusLabels[dateIndex] ?? "");
      if (!status.includes("空いています")) {
        continue;
      }
      const time = parseTimeRange(snapshotSlot.timeLabel);
      if (!time || (options.config.excludeStartingAtOrAfter && time.startTime >= options.config.excludeStartingAtOrAfter)) {
        continue;
      }

      const facilityName = shortFacilityName(snapshot.facilityName);
      const slotWithoutKey: Omit<AvailabilitySlot, "key"> = {
        date: options.target.isoDate,
        ymd: options.target.ymd,
        weekday: WEEKDAYS[new Date(`${options.target.isoDate}T12:00:00+09:00`).getDay()] ?? "",
        parkName: `板橋区 ${options.config.facilityName}`,
        facilityName,
        purposeLabel: options.config.purposeLabel,
        startTime: time.startTime,
        endTime: time.endTime,
        availableCount: null,
        rawReserveValue: status,
        pageUrl: options.pageUrl,
        detectedAt: options.detectedAt,
      };
      slots.push({ ...slotWithoutKey, key: slotKey(slotWithoutKey) });
    }
  }

  return slots;
}

async function clickAndWait(page: Page, locator: ReturnType<Page["locator"]>): Promise<void> {
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }).catch(() => null),
    locator.click(),
  ]);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
}

async function openCalendar(page: Page, config: ItabashiConfig): Promise<void> {
  await page.goto(config.baseUrl, { waitUntil: "domcontentloaded", timeout: config.navigationTimeoutMs });
  await clickAndWait(page, page.locator('a[onclick*="Guest"]'));
  await clickAndWait(page, page.locator('a[onclick*="Yoyaku"]'));
  await clickAndWait(page, page.getByText("施設を指定する", { exact: true }));
  await clickAndWait(page, page.getByText(config.facilityTypeLabel, { exact: true }));
  await clickAndWait(page, page.getByText(config.facilityGroupLabel, { exact: true }));

  const facilityRow = page.locator("tr", { hasText: config.facilityName }).first();
  if ((await facilityRow.count()) === 0) {
    throw new Error(`板橋区施設選択に「${config.facilityName}」が見つかりません`);
  }
  await facilityRow.click();
  await clickAndWait(page, page.locator("form").nth(1).locator('a[onclick*="Enter"]'));
  await page.waitForSelector("#optYear", { timeout: config.navigationTimeoutMs });
}

async function displayTargetWeek(page: Page, target: TargetDate, config: ItabashiConfig): Promise<void> {
  await page.selectOption("#optYear", String(target.year));
  await page.selectOption("#optMonth", String(target.month).padStart(2, "0"));
  await page.selectOption("#optDay", String(target.day).padStart(2, "0"));
  await clickAndWait(page, page.locator('a[onclick*="Setup"]'));
  await page.waitForSelector("td.facmds", { timeout: config.navigationTimeoutMs });
  await page.waitForTimeout(config.settleMs);
}

async function extractCalendarSnapshots(page: Page): Promise<ItabashiCalendarSnapshot[]> {
  return page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll<HTMLTableRowElement>("tr"));
    const result: ItabashiCalendarSnapshot[] = [];

    for (const [headingIndex, row] of rows.entries()) {
      const facilityCell = row.querySelector<HTMLTableCellElement>("td.facmds");
      if (!facilityCell) {
        continue;
      }

      let dateLabels: string[] = [];
      for (let index = headingIndex - 1; index >= 0; index -= 1) {
        const candidates = Array.from(rows[index]?.querySelectorAll<HTMLTableCellElement>("td") ?? [])
          .map((cell) => (cell.textContent || "").replace(/\s+/g, "").trim())
          .filter((text) => /^\d{1,2}月\d{1,2}日/.test(text));
        if (candidates.length >= 7) {
          dateLabels = candidates.slice(0, 7);
          break;
        }
      }

      const slots: ItabashiCalendarSlotSnapshot[] = [];
      for (let index = headingIndex + 1; index < rows.length; index += 1) {
        const slotRow = rows[index];
        if (!slotRow || slotRow.querySelector("td.facmds")) {
          break;
        }
        const timeCell = slotRow.querySelector<HTMLTableCellElement>("td.facmdstime");
        if (!timeCell) {
          if (slots.length > 0) {
            break;
          }
          continue;
        }
        const statusLabels = Array.from(slotRow.querySelectorAll<HTMLTableCellElement>("td"))
          .filter((cell) => cell !== timeCell)
          .map((cell) => {
            const imageLabels = Array.from(cell.querySelectorAll<HTMLImageElement>("img"))
              .map((image) => image.alt)
              .filter(Boolean);
            return imageLabels.join(" ") || (cell.textContent || "").trim();
          })
          .slice(0, 7);
        slots.push({ timeLabel: timeCell.textContent || "", statusLabels });
      }

      result.push({ facilityName: facilityCell.textContent || "", dateLabels, slots });
    }

    return result;
  });
}

export class ItabashiAvailabilityClient {
  private browser: Browser | null = null;

  constructor(private readonly config: ItabashiConfig) {}

  async search(targets: TargetDate[]): Promise<AvailabilitySlot[]> {
    this.browser = await chromium.launch({ headless: this.config.headless });
    const context = await this.browser.newContext({
      locale: "ja-JP",
      timezoneId: "Asia/Tokyo",
      viewport: { width: 1440, height: 1200 },
    });

    try {
      const page = await context.newPage();
      page.setDefaultTimeout(this.config.navigationTimeoutMs);
      page.setDefaultNavigationTimeout(this.config.navigationTimeoutMs);
      await openCalendar(page, this.config);

      const allSlots: AvailabilitySlot[] = [];
      for (const target of targets) {
        console.log(`板橋区 ${this.config.facilityName} 検索: ${target.isoDate}`);
        await displayTargetWeek(page, target, this.config);
        const detectedAt = new Date().toISOString();
        allSlots.push(
          ...calendarSnapshotsToSlots({
            snapshots: await extractCalendarSnapshots(page),
            target,
            config: this.config,
            pageUrl: page.url(),
            detectedAt,
          }),
        );
      }

      return allSlots.sort((left, right) =>
        `${left.ymd}${left.startTime}${left.facilityName}`.localeCompare(
          `${right.ymd}${right.startTime}${right.facilityName}`,
        ),
      );
    } finally {
      await context.close().catch(() => undefined);
      await this.close();
    }
  }

  async close(): Promise<void> {
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
  }
}

export const __privateForTests = { normalizeText, shortFacilityName, parseTimeRange, slotKey };
