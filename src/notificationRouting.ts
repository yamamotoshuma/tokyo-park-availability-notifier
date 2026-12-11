import type { AvailabilitySlot } from "./types.js";

export function groupTokyoParksNotifications<T extends Pick<AvailabilitySlot, "ymd">>(
  items: T[],
  privateDates: string[],
): Map<"discord" | "discordTokyoParks", T[]> {
  const privateYmds = new Set(privateDates.map((date) => date.replaceAll("-", "")));
  const groups = new Map<"discord" | "discordTokyoParks", T[]>();
  for (const item of items) {
    const destination = privateYmds.has(item.ymd) ? "discordTokyoParks" : "discord";
    const group = groups.get(destination) ?? [];
    group.push(item);
    groups.set(destination, group);
  }
  return groups;
}
