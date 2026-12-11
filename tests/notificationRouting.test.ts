import { expect, it } from "vitest";
import { groupParkNotifications } from "../src/notificationRouting.js";

it("routes only the specified park date privately, without duplicating it on the shared route", () => {
  const temporary = { ymd: "20261212", endTime: "17:00" };
  const evening = { ymd: "20261212", endTime: "19:00" };
  const regular = { ymd: "20261219", endTime: "15:00" };
  const groups = groupParkNotifications([temporary, evening, regular], ["2026-12-12"], "17:00");
  expect(groups.get("discordTokyoParks")).toEqual([temporary]);
  expect(groups.get("discord")).toEqual([evening, regular]);
  expect([...groupParkNotifications([regular], [])]).toEqual([["discord", [regular]]]);
});
