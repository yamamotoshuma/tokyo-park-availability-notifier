import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type {
  AppConfig,
  DiscordNotificationSecrets,
  SkytreeLeagueListingStatus,
  SkytreeLeagueSecrets,
} from "./types.js";

const DEFAULT_CONFIG: AppConfig = {
  tokyoParks: {
    baseUrl: "https://kouen.sports.metro.tokyo.lg.jp/web/index.jsp",
    purposeValue: "1000_1000",
    purposeLabel: "野球",
    parkName: "浮間公園",
    parkValue: "1100",
    facilityName: "野球場",
    targetSaturdayOccurrences: [1, 3, 5],
    includeNextMonthFromDay: 22,
    includePastDates: false,
    excludeStartingAtOrAfter: "19:00",
    additionalParkNames: [
      "城北中央公園",
      "赤塚公園",
      "光が丘公園",
      "石神井公園Ａ",
      "石神井公園Ｂ",
      "大泉中央公園",
    ],
    extraSearchDates: [],
    privateNotificationDates: [],
    dateSpecificParkSearches: [],
    headless: true,
    navigationTimeoutMs: 45_000,
    settleMs: 2_500,
  },
  itabashi: {
    enabled: true,
    baseUrl: "https://www.itabashi-shisetsu-yoyaku.jp/eshisetsu/menu/Welcome.cgi",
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
  },
  skytreeLeague: {
    enabled: true,
    loginUrl: "https://ts-league.com/team/order-made/login.php",
    scheduleUrl: "https://ts-league.com/team/order-made/schedule.php",
    targetSaturdayOccurrences: [1, 3, 5],
    includeNextMonthWhenRemainingTargetDatesAtMost: 2,
    includePastDates: false,
    targetAreas: [
      "北区",
      "板橋区",
      "練馬区",
      "豊島区",
      "文京区",
      "千代田区",
      "新宿区",
      "中野区",
      "杉並区",
      "埼玉県",
    ],
    competitionTypes: ["LG"],
    excludeWithinDays: 7,
    excludeStartingAtOrAfter: "19:00",
    excludedHostTeams: ["ORDERMADEBASEBALLclub"],
    ownTeamNames: ["ORDERMADE BASEBALL CLUB"],
    excludeDatesWithOwnTeamActivity: true,
    listingStatuses: ["openWithGround"],
    excludeDeadlineLabels: ["締切", "終了", "調整中"],
    headless: true,
    navigationTimeoutMs: 45_000,
    settleMs: 1_000,
  },
  storage: {
    notifiedPath: "data/notified.json",
  },
  notifications: {
    dryRun: false,
  },
};

export class ConfigError extends Error {}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function readString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;
}

function readNullableString(value: unknown, fallback: string | null): string | null {
  if (value === null) {
    return null;
  }
  return typeof value === "string" && value.trim() !== "" ? value.trim() : fallback;
}

function readNullableTime(value: unknown, fallback: string | null): string | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    return fallback;
  }

  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return fallback;
  }

  const hour = Number.parseInt(match[1] ?? "", 10);
  const minute = Number.parseInt(match[2] ?? "", 10);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return fallback;
  }

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function readNumberArray(value: unknown, fallback: number[]): number[] {
  if (!Array.isArray(value)) {
    return fallback;
  }

  const normalized = value
    .map((entry) => (typeof entry === "number" ? entry : Number.NaN))
    .filter((entry) => Number.isInteger(entry) && entry >= 1 && entry <= 5);

  return normalized.length > 0 ? Array.from(new Set(normalized)) : fallback;
}

function readStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) {
    return fallback;
  }

  const normalized = value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => entry !== "");

  return Array.from(new Set(normalized));
}

function readDateSpecificParkSearches(
  value: unknown,
  fallback: AppConfig["tokyoParks"]["dateSpecificParkSearches"],
): AppConfig["tokyoParks"]["dateSpecificParkSearches"] {
  if (!Array.isArray(value)) {
    return fallback;
  }

  const searches = value
    .map((entry) => {
      const record = asRecord(entry);
      const isoDate = typeof record.isoDate === "string" ? record.isoDate.trim() : "";
      const additionalParkNames = readStringArray(record.additionalParkNames, []);
      return isoDate.match(/^\d{4}-\d{2}-\d{2}$/) && additionalParkNames.length > 0
        ? { isoDate, additionalParkNames }
        : null;
    })
    .filter((entry): entry is AppConfig["tokyoParks"]["dateSpecificParkSearches"][number] => entry !== null);

  return searches;
}

function readListingStatusArray(value: unknown, fallback: SkytreeLeagueListingStatus[]): SkytreeLeagueListingStatus[] {
  if (!Array.isArray(value)) {
    return fallback;
  }

  const allowed = new Set<SkytreeLeagueListingStatus>(["openWithGround", "openWithoutGround"]);
  const normalized = value.filter((entry): entry is SkytreeLeagueListingStatus => {
    return typeof entry === "string" && allowed.has(entry as SkytreeLeagueListingStatus);
  });

  return normalized.length > 0 ? Array.from(new Set(normalized)) : fallback;
}

async function readJsonIfExists(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function loadConfig(projectRoot: string): Promise<AppConfig> {
  const configPath = process.env.AVAILABILITY_CONFIG
    ? resolve(projectRoot, process.env.AVAILABILITY_CONFIG)
    : join(projectRoot, "config", "availability.config.json");
  const raw = (await readJsonIfExists(configPath)) ?? {};

  const tokyoParksRaw = asRecord(raw.tokyoParks);
  const itabashiRaw = asRecord(raw.itabashi);
  const skytreeLeagueRaw = asRecord(raw.skytreeLeague);
  const storageRaw = asRecord(raw.storage);
  const notificationsRaw = asRecord(raw.notifications);

  return {
    tokyoParks: {
      baseUrl: readString(tokyoParksRaw.baseUrl, DEFAULT_CONFIG.tokyoParks.baseUrl),
      purposeValue: readString(tokyoParksRaw.purposeValue, DEFAULT_CONFIG.tokyoParks.purposeValue),
      purposeLabel: readString(tokyoParksRaw.purposeLabel, DEFAULT_CONFIG.tokyoParks.purposeLabel),
      parkName: readString(tokyoParksRaw.parkName, DEFAULT_CONFIG.tokyoParks.parkName),
      parkValue: readNullableString(tokyoParksRaw.parkValue, DEFAULT_CONFIG.tokyoParks.parkValue),
      facilityName: readNullableString(tokyoParksRaw.facilityName, DEFAULT_CONFIG.tokyoParks.facilityName),
      targetSaturdayOccurrences: readNumberArray(
        tokyoParksRaw.targetSaturdayOccurrences,
        DEFAULT_CONFIG.tokyoParks.targetSaturdayOccurrences,
      ),
      includeNextMonthFromDay: readNumber(
        tokyoParksRaw.includeNextMonthFromDay,
        DEFAULT_CONFIG.tokyoParks.includeNextMonthFromDay,
      ),
      includePastDates: readBoolean(tokyoParksRaw.includePastDates, DEFAULT_CONFIG.tokyoParks.includePastDates),
      excludeStartingAtOrAfter: readNullableTime(
        tokyoParksRaw.excludeStartingAtOrAfter,
        DEFAULT_CONFIG.tokyoParks.excludeStartingAtOrAfter,
      ),
      additionalParkNames: readStringArray(
        tokyoParksRaw.additionalParkNames,
        DEFAULT_CONFIG.tokyoParks.additionalParkNames,
      ),
      dateSpecificParkSearches: readDateSpecificParkSearches(
        tokyoParksRaw.dateSpecificParkSearches,
        DEFAULT_CONFIG.tokyoParks.dateSpecificParkSearches,
      ),
      extraSearchDates: readStringArray(tokyoParksRaw.extraSearchDates, DEFAULT_CONFIG.tokyoParks.extraSearchDates),
      privateNotificationDates: readStringArray(tokyoParksRaw.privateNotificationDates, []),
      headless: readBoolean(tokyoParksRaw.headless, DEFAULT_CONFIG.tokyoParks.headless),
      navigationTimeoutMs: readNumber(tokyoParksRaw.navigationTimeoutMs, DEFAULT_CONFIG.tokyoParks.navigationTimeoutMs),
      settleMs: readNumber(tokyoParksRaw.settleMs, DEFAULT_CONFIG.tokyoParks.settleMs),
    },
    itabashi: {
      enabled: readBoolean(itabashiRaw.enabled, DEFAULT_CONFIG.itabashi.enabled),
      extraSearchDates: readStringArray(itabashiRaw.extraSearchDates, []),
      facilityByDate: Object.fromEntries(
        Object.entries(asRecord(itabashiRaw.facilityByDate))
          .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim() !== "")
          .map(([date, name]) => [date, name.trim()]),
      ),
      additionalFacilitiesByDate: Object.fromEntries(
        Object.entries(asRecord(itabashiRaw.additionalFacilitiesByDate)).map(([date, value]) => [
          date,
          (Array.isArray(value) ? value : []).map(asRecord).flatMap((entry) => {
            const facilityName = readString(entry.facilityName, "");
            const facilityGroupLabel = readString(entry.facilityGroupLabel, "");
            return facilityName && facilityGroupLabel ? [{ facilityName, facilityGroupLabel }] : [];
          }),
        ]),
      ),
      baseUrl: readString(itabashiRaw.baseUrl, DEFAULT_CONFIG.itabashi.baseUrl),
      facilityTypeLabel: readString(itabashiRaw.facilityTypeLabel, DEFAULT_CONFIG.itabashi.facilityTypeLabel),
      facilityGroupLabel: readString(itabashiRaw.facilityGroupLabel, DEFAULT_CONFIG.itabashi.facilityGroupLabel),
      facilityName: readString(itabashiRaw.facilityName, DEFAULT_CONFIG.itabashi.facilityName),
      purposeLabel: readString(itabashiRaw.purposeLabel, DEFAULT_CONFIG.itabashi.purposeLabel),
      targetSaturdayOccurrences: readNumberArray(
        itabashiRaw.targetSaturdayOccurrences,
        DEFAULT_CONFIG.itabashi.targetSaturdayOccurrences,
      ),
      includePastDates: readBoolean(itabashiRaw.includePastDates, DEFAULT_CONFIG.itabashi.includePastDates),
      bookingReleaseMonthsBefore: readNumber(
        itabashiRaw.bookingReleaseMonthsBefore,
        DEFAULT_CONFIG.itabashi.bookingReleaseMonthsBefore,
      ),
      bookingReleaseDay: readNumber(itabashiRaw.bookingReleaseDay, DEFAULT_CONFIG.itabashi.bookingReleaseDay),
      januaryBookingReleaseDay: readNumber(
        itabashiRaw.januaryBookingReleaseDay,
        DEFAULT_CONFIG.itabashi.januaryBookingReleaseDay,
      ),
      bookingReleaseHour: readNumber(
        itabashiRaw.bookingReleaseHour,
        DEFAULT_CONFIG.itabashi.bookingReleaseHour,
      ),
      excludeStartingAtOrAfter: readNullableTime(
        itabashiRaw.excludeStartingAtOrAfter,
        DEFAULT_CONFIG.itabashi.excludeStartingAtOrAfter,
      ),
      headless: readBoolean(itabashiRaw.headless, DEFAULT_CONFIG.itabashi.headless),
      navigationTimeoutMs: readNumber(
        itabashiRaw.navigationTimeoutMs,
        DEFAULT_CONFIG.itabashi.navigationTimeoutMs,
      ),
      settleMs: readNumber(itabashiRaw.settleMs, DEFAULT_CONFIG.itabashi.settleMs),
    },
    skytreeLeague: {
      enabled: readBoolean(skytreeLeagueRaw.enabled, DEFAULT_CONFIG.skytreeLeague.enabled),
      loginUrl: readString(skytreeLeagueRaw.loginUrl, DEFAULT_CONFIG.skytreeLeague.loginUrl),
      scheduleUrl: readString(skytreeLeagueRaw.scheduleUrl, DEFAULT_CONFIG.skytreeLeague.scheduleUrl),
      targetSaturdayOccurrences: readNumberArray(
        skytreeLeagueRaw.targetSaturdayOccurrences,
        DEFAULT_CONFIG.skytreeLeague.targetSaturdayOccurrences,
      ),
      includeNextMonthWhenRemainingTargetDatesAtMost: readNumber(
        skytreeLeagueRaw.includeNextMonthWhenRemainingTargetDatesAtMost,
        DEFAULT_CONFIG.skytreeLeague.includeNextMonthWhenRemainingTargetDatesAtMost,
      ),
      includePastDates: readBoolean(skytreeLeagueRaw.includePastDates, DEFAULT_CONFIG.skytreeLeague.includePastDates),
      targetAreas: readStringArray(skytreeLeagueRaw.targetAreas, DEFAULT_CONFIG.skytreeLeague.targetAreas),
      competitionTypes: readStringArray(
        skytreeLeagueRaw.competitionTypes,
        DEFAULT_CONFIG.skytreeLeague.competitionTypes,
      ),
      excludeWithinDays: readNumber(skytreeLeagueRaw.excludeWithinDays, DEFAULT_CONFIG.skytreeLeague.excludeWithinDays),
      excludeStartingAtOrAfter: readNullableTime(
        skytreeLeagueRaw.excludeStartingAtOrAfter,
        DEFAULT_CONFIG.skytreeLeague.excludeStartingAtOrAfter,
      ),
      excludedHostTeams: readStringArray(
        skytreeLeagueRaw.excludedHostTeams,
        DEFAULT_CONFIG.skytreeLeague.excludedHostTeams,
      ),
      ownTeamNames: readStringArray(skytreeLeagueRaw.ownTeamNames, DEFAULT_CONFIG.skytreeLeague.ownTeamNames),
      excludeDatesWithOwnTeamActivity: readBoolean(
        skytreeLeagueRaw.excludeDatesWithOwnTeamActivity,
        DEFAULT_CONFIG.skytreeLeague.excludeDatesWithOwnTeamActivity,
      ),
      listingStatuses: readListingStatusArray(
        skytreeLeagueRaw.listingStatuses,
        DEFAULT_CONFIG.skytreeLeague.listingStatuses,
      ),
      excludeDeadlineLabels: readStringArray(
        skytreeLeagueRaw.excludeDeadlineLabels,
        DEFAULT_CONFIG.skytreeLeague.excludeDeadlineLabels,
      ),
      headless: readBoolean(skytreeLeagueRaw.headless, DEFAULT_CONFIG.skytreeLeague.headless),
      navigationTimeoutMs: readNumber(
        skytreeLeagueRaw.navigationTimeoutMs,
        DEFAULT_CONFIG.skytreeLeague.navigationTimeoutMs,
      ),
      settleMs: readNumber(skytreeLeagueRaw.settleMs, DEFAULT_CONFIG.skytreeLeague.settleMs),
    },
    storage: {
      notifiedPath: readString(storageRaw.notifiedPath, DEFAULT_CONFIG.storage.notifiedPath),
    },
    notifications: {
      dryRun: readBoolean(notificationsRaw.dryRun, DEFAULT_CONFIG.notifications.dryRun),
      privateParkLatestEndTime: readNullableTime(notificationsRaw.privateParkLatestEndTime, null),
      focusedParkSearchDate: readString(notificationsRaw.focusedParkSearchDate, ""),
      focusedParkSearchUntil: readString(notificationsRaw.focusedParkSearchUntil, ""),
    },
  };
}

function assertString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ConfigError(`notifications.local.json: missing string field "${field}"`);
  }
  return value.trim();
}

export async function loadDiscordSecrets(
  projectRoot: string,
  destination: "discord" | "discordTokyoParks" = "discord",
): Promise<DiscordNotificationSecrets | null> {
  const raw = await readJsonIfExists(join(projectRoot, "secrets", "notifications.local.json"));
  if (!raw) {
    return null;
  }

  const notifications = asRecord(raw.notifications ?? raw);
  const discord = asRecord(notifications[destination] ?? raw[destination]);
  if (!("webhookUrl" in discord)) {
    return null;
  }

  const webhookUrl = assertString(discord.webhookUrl, `${destination}.webhookUrl`);
  if (webhookUrl === "SET_LOCALLY") {
    return null;
  }

  if (destination === "discordTokyoParks") {
    const shared = asRecord(notifications.discord ?? raw.discord);
    if (webhookUrl === readString(shared.webhookUrl, "")) {
      throw new ConfigError("The Tokyo parks webhook must differ from the shared webhook");
    }
  }

  return {
    webhookUrl,
  };
}

export async function loadSkytreeLeagueSecrets(projectRoot: string): Promise<SkytreeLeagueSecrets | null> {
  const raw = await readJsonIfExists(join(projectRoot, "secrets", "notifications.local.json"));
  if (!raw) {
    return null;
  }

  const notifications = asRecord(raw.notifications ?? raw);
  const skytreeLeague = asRecord(notifications.skytreeLeague ?? raw.skytreeLeague);
  const userIdRaw = skytreeLeague.userId ?? skytreeLeague.userid;
  const passwordRaw = skytreeLeague.password;
  if (!userIdRaw && !passwordRaw) {
    return null;
  }

  const userId = assertString(userIdRaw, "skytreeLeague.userId");
  const password = assertString(passwordRaw, "skytreeLeague.password");
  if (userId === "SET_LOCALLY" || password === "SET_LOCALLY") {
    return null;
  }

  return {
    userId,
    password,
  };
}
