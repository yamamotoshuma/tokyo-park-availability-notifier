import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, loadDiscordSecrets } from "../src/config.js";

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function loadConfigFrom(config: unknown) {
  const root = await mkdtemp(join(tmpdir(), "availability-config-"));
  temporaryRoots.push(root);
  await mkdir(join(root, "config"));
  await writeFile(join(root, "config", "availability.config.json"), JSON.stringify(config));
  return loadConfig(root);
}

async function writeNotificationsSecrets(secrets: unknown) {
  const root = await mkdtemp(join(tmpdir(), "availability-secrets-"));
  temporaryRoots.push(root);
  await mkdir(join(root, "secrets"));
  await writeFile(join(root, "secrets", "notifications.local.json"), JSON.stringify(secrets));
  return root;
}

describe("loadConfig", () => {
  it("normalizes time filters and allows optional filters to be disabled", async () => {
    const config = await loadConfigFrom({
      tokyoParks: {
        excludeStartingAtOrAfter: "9:00",
        additionalParkNames: ["城北中央公園", "赤塚公園", "城北中央公園"],
        dateSpecificParkSearches: [
          {
            isoDate: "2026-07-18",
            additionalParkNames: ["舎人公園", "城北中央公園"],
          },
        ],
      },
      itabashi: {
        enabled: false,
        facilityByDate: { "2026-12-12": "城北野球場" },
        excludeStartingAtOrAfter: "9:00",
        bookingReleaseHour: 8,
      },
      skytreeLeague: {
        excludeStartingAtOrAfter: null,
        excludedHostTeams: [],
        ownTeamNames: ["ORDERMADE BASEBALL CLUB"],
        excludeDatesWithOwnTeamActivity: false,
        targetAreas: [],
        competitionTypes: [],
      },
    });

    expect(config.tokyoParks.excludeStartingAtOrAfter).toBe("09:00");
    expect(config.tokyoParks.additionalParkNames).toEqual(["城北中央公園", "赤塚公園"]);
    expect(config.tokyoParks.dateSpecificParkSearches).toEqual([
      {
        isoDate: "2026-07-18",
        additionalParkNames: ["舎人公園", "城北中央公園"],
      },
    ]);
    expect(config.itabashi.enabled).toBe(false);
    expect(config.itabashi.facilityByDate).toEqual({ "2026-12-12": "城北野球場" });
    expect(config.itabashi.facilityName).toBe("小豆沢野球場");
    expect(config.itabashi.excludeStartingAtOrAfter).toBe("09:00");
    expect(config.itabashi.bookingReleaseHour).toBe(8);
    expect(config.skytreeLeague.excludeStartingAtOrAfter).toBeNull();
    expect(config.skytreeLeague.excludedHostTeams).toEqual([]);
    expect(config.skytreeLeague.ownTeamNames).toEqual(["ORDERMADE BASEBALL CLUB"]);
    expect(config.skytreeLeague.excludeDatesWithOwnTeamActivity).toBe(false);
    expect(config.skytreeLeague.targetAreas).toEqual([]);
    expect(config.skytreeLeague.competitionTypes).toEqual([]);
  });
});

describe("loadDiscordSecrets", () => {
  it("routes Tokyo parks to a dedicated webhook and never falls back to the shared one", async () => {
    const shared = { webhookUrl: "https://discord.com/api/webhooks/shared" };
    const personal = { webhookUrl: "https://discord.com/api/webhooks/personal" };
    const sharedOnly = await writeNotificationsSecrets({ discord: shared });
    await expect(loadDiscordSecrets(sharedOnly, "discordTokyoParks")).resolves.toBeNull();
    const both = await writeNotificationsSecrets({ discord: shared, discordTokyoParks: personal });
    await expect(loadDiscordSecrets(both, "discordTokyoParks")).resolves.toEqual(personal);
    await expect(loadDiscordSecrets(both)).resolves.toEqual(shared);
    const same = await writeNotificationsSecrets({ discord: shared, discordTokyoParks: shared });
    await expect(loadDiscordSecrets(same, "discordTokyoParks")).rejects.toThrow("must differ");
  });
  it("loads a configured Discord webhook", async () => {
    const root = await writeNotificationsSecrets({
      discord: {
        webhookUrl: "https://discord.com/api/webhooks/example",
      },
    });

    await expect(loadDiscordSecrets(root)).resolves.toEqual({
      webhookUrl: "https://discord.com/api/webhooks/example",
    });
  });

  it("ignores placeholder Discord webhook settings", async () => {
    const root = await writeNotificationsSecrets({
      discord: {
        webhookUrl: "SET_LOCALLY",
      },
    });

    await expect(loadDiscordSecrets(root)).resolves.toBeNull();
  });
});
