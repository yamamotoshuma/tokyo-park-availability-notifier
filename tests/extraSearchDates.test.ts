import { expect, it } from "vitest";
import { addExtraSearchDates } from "../src/dateTargets.js";

it("adds a second Saturday once and ignores expired and invalid dates", () => {
  const dates = addExtraSearchDates([], ["2026-12-12", "2026-12-12", "2026-12-05", "2027-02-30"], "2026-12-11");
  expect(dates).toEqual([{ isoDate: "2026-12-12", ymd: "20261212", year: 2026, month: 12, day: 12, occurrence: 2 }]);
  expect(addExtraSearchDates(dates, ["2026-12-12"], "2026-12-11")).toEqual(dates);
});
