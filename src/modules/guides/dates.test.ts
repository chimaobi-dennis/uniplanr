import { describe, expect, it } from "vitest";
import { addCalendarDays, isPast, localDate, zonedToInstant } from "./dates";

describe("dates", () => {
  it("stores deadline as instant + zone and shows local date", () => {
    // 23:59 Stockholm on 15 Jan (CET, UTC+1) = 22:59Z
    const at = new Date(zonedToInstant({ y: 2027, mo: 1, d: 15, h: 23, mi: 59, s: 0 }, "Europe/Stockholm")).toISOString();
    expect(at).toBe("2027-01-15T22:59:00.000Z");
    expect(localDate({ at, timeZone: "Europe/Stockholm" })).toBe("2027-01-15");
    expect(localDate({ at, timeZone: "Asia/Tokyo" })).toBe("2027-01-16");
  });
  it("keeps wall-clock time across the spring DST change (Stockholm 2027-03-28)", () => {
    const start = { at: "2027-03-20T22:59:00.000Z", timeZone: "Europe/Stockholm" }; // 23:59 CET
    const r = addCalendarDays(start, 14); // 2027-04-03 23:59 CEST = 21:59Z
    expect(r.at).toBe("2027-04-03T21:59:00.000Z");
  });
  it("keeps wall-clock time across the autumn DST change", () => {
    const start = { at: "2027-10-20T21:59:00.000Z", timeZone: "Europe/Stockholm" }; // 23:59 CEST
    expect(addCalendarDays(start, 14).at).toBe("2027-11-03T22:59:00.000Z");
  });
  it("negative offsets and timeOfDay", () => {
    const d = { at: "2027-01-15T22:59:00.000Z", timeZone: "Europe/Stockholm" };
    expect(addCalendarDays(d, -14, "12:00").at).toBe("2027-01-01T11:00:00.000Z");
  });
  it("handles a time inside the spring gap by moving forward", () => {
    const ms = zonedToInstant({ y: 2027, mo: 3, d: 28, h: 2, mi: 30, s: 0 }, "Europe/Stockholm");
    expect(new Date(ms).toISOString()).toBe("2027-03-28T01:30:00.000Z"); // 03:30 CEST
  });
  it("round boundary: exactly at the deadline is not past; one second later is", () => {
    const d = { at: "2027-01-15T22:59:00.000Z", timeZone: "Europe/Stockholm" };
    expect(isPast(d, "2027-01-15T22:59:00.000Z")).toBe(false);
    expect(isPast(d, "2027-01-15T22:59:01.000Z")).toBe(true);
  });
  it("works for a zone ahead of UTC across the date line", () => {
    const at = new Date(zonedToInstant({ y: 2027, mo: 1, d: 15, h: 0, mi: 0, s: 0 }, "Pacific/Auckland")).toISOString();
    expect(at).toBe("2027-01-14T11:00:00.000Z");
  });
});
