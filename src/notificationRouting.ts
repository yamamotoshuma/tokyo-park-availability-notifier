import type { AvailabilitySlot } from "./types.js";

export function groupParkNotifications<T extends Pick<AvailabilitySlot, "ymd" | "endTime">>(
  items: T[],
  privateDates: string[],
  latestEndTime?: string | null,
): Map<"discord" | "discordTokyoParks", T[]> {
  const privateYmds = new Set(privateDates.map((date) => date.replaceAll("-", "")));
  const groups = new Map<"discord" | "discordTokyoParks", T[]>();
  for (const item of items) {
    const isPrivate = privateYmds.has(item.ymd) && (!latestEndTime || item.endTime <= latestEndTime);
    const destination = isPrivate ? "discordTokyoParks" : "discord";
    const group = groups.get(destination) ?? [];
    group.push(item);
    groups.set(destination, group);
  }
  return groups;
}
