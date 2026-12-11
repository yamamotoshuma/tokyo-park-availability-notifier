import { expect, it } from "vitest";
import { groupTokyoParksNotifications } from "../src/notificationRouting.js";

it("routes only the specified park date privately, without duplicating it on the shared route", () => {
  const temporary = { ymd: "20261212" };
  const regular = { ymd: "20261219" };
  const groups = groupTokyoParksNotifications([temporary, regular], ["2026-12-12"]);
  expect(groups.get("discordTokyoParks")).toEqual([temporary]);
  expect(groups.get("discord")).toEqual([regular]);
  expect([...groupTokyoParksNotifications([regular], [])]).toEqual([["discord", [regular]]]);
});
