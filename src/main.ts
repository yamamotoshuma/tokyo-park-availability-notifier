import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { loadConfig, loadDiscordSecrets, loadSkytreeLeagueSecrets } from "./config.js";
import { addExtraSearchDates, buildTargetDates, formatIsoDate, formatYmd } from "./dateTargets.js";
import { DiscordNotifier } from "./discordNotifier.js";
import { ItabashiAvailabilityClient } from "./itabashiAvailabilityClient.js";
import { buildItabashiTargetDates } from "./itabashiDateTargets.js";
import { buildAvailabilityMessage, buildItabashiAvailabilityMessage, buildSkytreeLeagueMessage } from "./message.js";
import { findNewItems, NotifiedStore } from "./notifiedStore.js";
import { groupParkNotifications } from "./notificationRouting.js";
import { SkytreeLeagueClient } from "./skytreeLeagueClient.js";
import { TokyoParksAvailabilityClient } from "./tokyoParksAvailabilityClient.js";
import type { AppConfig, AvailabilitySlot, NotifiableItem } from "./types.js";

const DEFAULT_INTERVAL_MINUTES = 60;

function parseIntervalMs(): number {
  const raw = process.env.CHECK_INTERVAL_MINUTES;
  const parsed = raw ? Number.parseInt(raw, 10) : DEFAULT_INTERVAL_MINUTES;
  const minutes = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_INTERVAL_MINUTES;
  return minutes * 60 * 1000;
}

function isWatchMode(): boolean {
  return process.argv.includes("--watch");
}

async function sendNotification(options: {
  projectRoot: string;
  config: AppConfig;
  message: string;
  itemCount: number;
  label: string;
  destination?: "discord" | "discordTokyoParks";
}): Promise<boolean> {
  if (options.config.notifications.dryRun) {
    console.log("[dry-run] 通知は送信しません。");
    console.log(options.message);
    return false;
  }

  try {
    const discordSecrets = await loadDiscordSecrets(options.projectRoot, options.destination);
    if (discordSecrets) {
      await new DiscordNotifier(discordSecrets).send(options.message);
      console.log(`Discord通知を送信しました: ${options.label} ${options.itemCount}件`);
      return true;
    } else {
      console.warn(`Discord通知設定がないため送信しません: ${options.label}`);
    }
  } catch {
    console.error(`Discord通知に失敗しました: ${options.label}`);
  }

  console.log(options.message);
  return false;
}

async function saveDetectedItems<T extends NotifiableItem>(options: {
  store: NotifiedStore;
  items: T[];
  notifiedNewItems: T[];
  runAt: string;
  minYmdToKeep: string;
}): Promise<void> {
  await options.store.saveRun(options.items, options.notifiedNewItems, options.runAt, options.minYmdToKeep);
}

function selectSlots<T extends AvailabilitySlot>(
  slots: T[], config: AppConfig, now: Date, focusedDate?: string,
): T[] {
  const window = activeFocusedDate(config, now);
  if (!window) return focusedDate ? [] : slots;
  const cutoff = config.notifications.privateParkLatestEndTime ?? "17:00";
  const currentTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(now);
  return slots.filter((slot) => {
    const inWindow = slot.date === window && slot.endTime <= cutoff;
    return focusedDate ? inWindow && (slot.date !== jstDate(now) || slot.startTime >= currentTime) : !inWindow;
  });
}

function jstDate(now: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(now);
}

function activeFocusedDate(config: AppConfig, now: Date): string | undefined {
  const target = config.notifications.focusedParkSearchDate;
  const until = config.notifications.focusedParkSearchUntil;
  if (until) return now.getTime() < Date.parse(until) ? target : undefined;
  return target === jstDate(now) ? target : undefined;
}

async function getParkNotificationState(options: {
  projectRoot: string; config: AppConfig; store: NotifiedStore; focusedDate?: string;
}) {
  const state = await options.store.get();
  const date = options.config.notifications.focusedParkSearchDate;
  if (!options.focusedDate && date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const focused = await NotifiedStore.fromProjectRoot(options.projectRoot, `data/focused-parks-${date}.json`).get();
    return { ...state, notified: [...state.notified, ...focused.notified] };
  }
  return state;
}

async function runTokyoParks(options: {
  projectRoot: string;
  config: AppConfig;
  store: NotifiedStore;
  now: Date;
  runAt: string;
  minYmdToKeep: string;
  excludedYmds: string[];
  focusedDate?: string;
}): Promise<void> {
  const excludedYmds = new Set(options.excludedYmds);
  const regularTargets = buildTargetDates({
    referenceDate: options.now,
    occurrences: options.config.tokyoParks.targetSaturdayOccurrences,
    includeNextMonthFromDay: options.config.tokyoParks.includeNextMonthFromDay,
    includePastDates: options.config.tokyoParks.includePastDates,
  });
  const baseTargets = addExtraSearchDates(regularTargets, options.config.tokyoParks.extraSearchDates, formatIsoDate(options.now));
  const excludedTargetYmds = baseTargets.filter((target) => excludedYmds.has(target.ymd)).map((target) => target.ymd);
  const targets = baseTargets.filter((target) =>
    !excludedYmds.has(target.ymd) && (!options.focusedDate || target.isoDate === options.focusedDate),
  );

  if (excludedTargetYmds.length > 0) {
    console.log(`都立公園 自チーム関与日のため通知対象外: ${excludedTargetYmds.join(", ")}`);
  }

  if (targets.length === 0) {
    console.log("都立公園の検索対象日がありません。");
    return;
  }

  console.log(`都立公園 検索対象: ${targets.map((target) => target.isoDate).join(", ")}`);
  const state = await getParkNotificationState(options);
  const client = new TokyoParksAvailabilityClient(options.config.tokyoParks);
  const slots = selectSlots(await client.search(targets), options.config, options.now, options.focusedDate);
  const newSlots = findNewItems(slots, state);
  const notifiedNewSlots: typeof newSlots = [];

  for (const [destination, items] of groupParkNotifications(
    newSlots, options.config.tokyoParks.privateNotificationDates, options.config.notifications.privateParkLatestEndTime,
  )) {
    const sent = await sendNotification({
      projectRoot: options.projectRoot,
      config: options.config,
      message: buildAvailabilityMessage(items, options.config.tokyoParks.baseUrl),
      itemCount: items.length,
      label: "都立公園",
      destination: options.focusedDate ? "discordTokyoParks" : destination,
    });
    if (sent) {
      notifiedNewSlots.push(...items);
    }
  }
  if (newSlots.length === 0) {
    console.log(`都立公園の新規通知対象はありません。検出空き: ${slots.length}件`);
  }

  await saveDetectedItems({
    store: options.store,
    items: slots,
    notifiedNewItems: notifiedNewSlots,
    runAt: options.runAt,
    minYmdToKeep: options.minYmdToKeep,
  });
}

async function runItabashi(options: {
  projectRoot: string;
  config: AppConfig;
  store: NotifiedStore;
  now: Date;
  runAt: string;
  minYmdToKeep: string;
  excludedYmds: string[];
  focusedDate?: string;
}): Promise<void> {
  if (!options.config.itabashi.enabled) {
    return;
  }

  const excludedYmds = new Set(options.excludedYmds);
  const baseTargets = buildItabashiTargetDates({ referenceDate: options.now, config: options.config.itabashi });
  const excludedTargetYmds = baseTargets.filter((target) => excludedYmds.has(target.ymd)).map((target) => target.ymd);
  const targets = baseTargets.filter((target) =>
    !excludedYmds.has(target.ymd) && (!options.focusedDate || target.isoDate === options.focusedDate),
  );

  if (excludedTargetYmds.length > 0) {
    console.log(`板橋区 自チーム関与日のため通知対象外: ${excludedTargetYmds.join(", ")}`);
  }
  if (targets.length === 0) {
    console.log("板橋区の検索対象日がありません。");
    return;
  }

  const state = await getParkNotificationState(options);
  const itabashi = options.config.itabashi;
  const targetsByFacility = new Map<string, { facilityName: string; facilityGroupLabel: string; dates: typeof targets }>();
  for (const target of targets) {
    const facilities = [{
      facilityName: itabashi.facilityByDate?.[target.isoDate] ?? itabashi.facilityName,
      facilityGroupLabel: itabashi.facilityGroupLabel,
    }, ...(itabashi.additionalFacilitiesByDate?.[target.isoDate] ?? [])];
    for (const facility of facilities) {
      const key = JSON.stringify([facility.facilityGroupLabel, facility.facilityName]);
      const entry = targetsByFacility.get(key) ?? { ...facility, dates: [] };
      if (!entry.dates.includes(target)) entry.dates.push(target);
      targetsByFacility.set(key, entry);
    }
  }
  const slots = [];
  const errors = [];
  for (const { facilityName, facilityGroupLabel, dates } of targetsByFacility.values()) {
    try {
      slots.push(...selectSlots(
        await new ItabashiAvailabilityClient({ ...itabashi, facilityName, facilityGroupLabel }).search(dates),
        options.config, options.now, options.focusedDate,
      ));
    } catch (error) {
      errors.push(error);
    }
  }
  const newSlots = findNewItems(slots, state);
  const notifiedNewSlots: typeof newSlots = [];

  for (const [destination, items] of groupParkNotifications(
    newSlots, options.config.tokyoParks.privateNotificationDates, options.config.notifications.privateParkLatestEndTime,
  )) {
    const sent = await sendNotification({
      projectRoot: options.projectRoot,
      config: options.config,
      message: buildItabashiAvailabilityMessage(items),
      itemCount: items.length,
      label: "板橋区",
      destination: options.focusedDate ? "discordTokyoParks" : destination,
    });
    if (sent) notifiedNewSlots.push(...items);
  }
  if (newSlots.length === 0) {
    console.log(`板橋区の新規通知対象はありません。検出空き: ${slots.length}件`);
  }

  await saveDetectedItems({
    store: options.store,
    items: slots,
    notifiedNewItems: notifiedNewSlots,
    runAt: options.runAt,
    minYmdToKeep: options.minYmdToKeep,
  });
  if (errors.length) throw new AggregateError(errors, "板橋区の一部施設で検索に失敗しました");
}

async function runSkytreeLeague(options: {
  projectRoot: string;
  config: AppConfig;
  store: NotifiedStore;
  now: Date;
  runAt: string;
  minYmdToKeep: string;
}): Promise<string[]> {
  if (!options.config.skytreeLeague.enabled) {
    return [];
  }

  const secrets = await loadSkytreeLeagueSecrets(options.projectRoot);
  if (!secrets) {
    console.warn("スカイツリーグ認証情報がないため、試合募集検索はスキップします。");
    return [];
  }

  const targets = buildTargetDates({
    referenceDate: options.now,
    occurrences: options.config.skytreeLeague.targetSaturdayOccurrences,
    includeNextMonthWhenRemainingTargetDatesAtMost:
      options.config.skytreeLeague.includeNextMonthWhenRemainingTargetDatesAtMost,
    includePastDates: options.config.skytreeLeague.includePastDates,
  });

  if (targets.length === 0) {
    console.log("スカイツリーグの検索対象日がありません。");
    return [];
  }

  const areaText =
    options.config.skytreeLeague.targetAreas.length > 0
      ? ` / 対象地域: ${options.config.skytreeLeague.targetAreas.join(", ")}`
      : "";
  console.log(`スカイツリーグ 検索対象: ${targets.map((target) => target.isoDate).join(", ")}${areaText}`);

  const state = await options.store.get();
  const client = new SkytreeLeagueClient(options.config.skytreeLeague, secrets);
  const result = await client.search(targets, options.now);
  const listings = result.listings;
  const targetYmds = new Set(targets.map((target) => target.ymd));
  const excludedTargetYmds = result.ownTeamOccupiedYmds.filter((ymd) => targetYmds.has(ymd));
  if (excludedTargetYmds.length > 0) {
    console.log(`自チーム関与日のため通知対象外: ${excludedTargetYmds.join(", ")}`);
  }
  const newListings = findNewItems(listings, state);
  let notifiedNewListings = newListings;

  if (newListings.length > 0) {
    const message = buildSkytreeLeagueMessage(newListings);
    const sent = await sendNotification({
      projectRoot: options.projectRoot,
      config: options.config,
      message,
      itemCount: newListings.length,
      label: "スカイツリーグ",
    });
    if (!sent) {
      notifiedNewListings = [];
    }
  } else {
    console.log(`スカイツリーグの新規通知対象はありません。検出募集: ${listings.length}件`);
  }

  await saveDetectedItems({
    store: options.store,
    items: listings,
    notifiedNewItems: notifiedNewListings,
    runAt: options.runAt,
    minYmdToKeep: options.minYmdToKeep,
  });

  return result.ownTeamOccupiedYmds;
}

async function runOnce(projectRoot: string): Promise<void> {
  const config = await loadConfig(projectRoot);
  const now = new Date();
  const runAt = new Date().toISOString();
  const minYmdToKeep = formatYmd(now);
  const store = NotifiedStore.fromProjectRoot(projectRoot, config.storage.notifiedPath);

  let ownTeamOccupiedYmds: string[] = [];
  let skytreeLeagueError: unknown = null;
  try {
    ownTeamOccupiedYmds = await runSkytreeLeague({
      projectRoot,
      config,
      store,
      now,
      runAt,
      minYmdToKeep,
    });
  } catch (error) {
    skytreeLeagueError = error;
    console.error(`スカイツリーグ検索に失敗しました。都立公園検索は継続します: ${String(error)}`);
  }

  const errors: unknown[] = skytreeLeagueError ? [skytreeLeagueError] : [];
  try {
    await runTokyoParks({
      projectRoot,
      config,
      store,
      now,
      runAt,
      minYmdToKeep,
      excludedYmds: ownTeamOccupiedYmds,
    });
  } catch (error) {
    errors.push(error);
    console.error(`都立公園検索に失敗しました。板橋区検索は継続します: ${String(error)}`);
  }

  try {
    await runItabashi({
      projectRoot,
      config,
      store,
      now,
      runAt,
      minYmdToKeep,
      excludedYmds: ownTeamOccupiedYmds,
    });
  } catch (error) {
    errors.push(error);
    console.error(`板橋区の検索に失敗しました: ${String(error)}`);
  }

  if (errors.length > 0) {
    throw new AggregateError(errors, "一部の検索処理に失敗しました");
  }
}

async function runFocusedSearch(projectRoot: string, date: string): Promise<void> {
  const config = await loadConfig(projectRoot);
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tokyo", hour: "2-digit", hourCycle: "h23",
  }).format(now));
  if (activeFocusedDate(config, now) !== date) return;
  if (!config.notifications.focusedParkSearchUntil && (hour < 7 || hour >= 17)) return;
  const options = {
    projectRoot, config, now, runAt: now.toISOString(), minYmdToKeep: date.replaceAll("-", ""),
    store: NotifiedStore.fromProjectRoot(projectRoot, `data/focused-parks-${date}.json`),
    excludedYmds: [], focusedDate: date,
  };
  const errors: unknown[] = [];
  for (const search of [runTokyoParks, runItabashi]) {
    try {
      await search(options);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "一部の臨時検索に失敗しました");
}

async function main(): Promise<void> {
  const projectRoot = resolve(process.cwd());
  const focusArg = process.argv.find((arg) => arg.startsWith("--focused-park-search="));
  if (focusArg !== undefined) {
    await runFocusedSearch(projectRoot, focusArg.slice("--focused-park-search=".length));
    return;
  }
  const searchArg = process.argv.find((arg) => arg.startsWith("--tokyo-parks-search="));
  if (searchArg !== undefined) {
    const config = await loadConfig(projectRoot);
    const searchDate = searchArg.slice("--tokyo-parks-search=".length);
    const targets = addExtraSearchDates([], [searchDate], formatIsoDate(new Date()));
    if (targets.length !== 1) throw new Error("Specify a valid current or future date (YYYY-MM-DD)");
    const slots = await new TokyoParksAvailabilityClient(config.tokyoParks).search(targets);
    console.log(slots.length ? buildAvailabilityMessage(slots, config.tokyoParks.baseUrl) : `${searchDate}: 空きなし`);
    return;
  }
  if (!isWatchMode()) {
    await runOnce(projectRoot);
    return;
  }

  const intervalMs = parseIntervalMs();
  console.log(`watch mode: ${Math.round(intervalMs / 60_000)}分ごとに検索します。`);
  for (;;) {
    try {
      await runOnce(projectRoot);
    } catch (error) {
      console.error(error instanceof Error ? error.stack ?? error.message : error);
    }
    await sleep(intervalMs);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
