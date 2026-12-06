import { describe, expect, it } from "bun:test";
import {
  fromIstParts,
  fromPicker,
  istLabel,
  maskDate,
  maskTime,
  spanLabel,
  toIstParts,
  toPicker,
  windowProblem,
} from "./ist-time";

// 8 Dec 2026, 9:00 PM IST.
const OPEN = "2026-12-08T15:30:00.000Z";

describe("IST admin times", () => {
  it("round trips an instant through the typed fields", () => {
    expect(toIstParts(OPEN)).toEqual({ date: "08-12-2026", time: "21:00" });
    const iso = fromIstParts("08-12-2026", "21:00");
    expect(iso).toBe("2026-12-08T21:00:00+05:30");
    expect(new Date(iso ?? "").toISOString()).toBe(OPEN);
  });

  it("crosses midnight into the IST day", () => {
    // 9 Dec 11:59 PM IST is still 9 Dec in UTC; 10 Dec 1 AM IST is not.
    expect(toIstParts("2026-12-09T18:29:00.000Z").date).toBe("09-12-2026");
    expect(toIstParts("2026-12-09T19:30:00.000Z")).toEqual({
      date: "10-12-2026",
      time: "01:00",
    });
  });

  it("refuses dates and times that are not real", () => {
    expect(fromIstParts("31-02-2026", "10:00")).toBeNull();
    expect(fromIstParts("2026-12-08", "10:00")).toBeNull();
    expect(fromIstParts("08-12-2026", "24:00")).toBeNull();
    expect(fromIstParts("08-12-2026", "9:00")).toBeNull();
    expect(fromIstParts("29-02-2028", "00:00")).not.toBeNull();
  });

  it("speaks the calendar picker's format both ways", () => {
    expect(toPicker("08-12-2026", "21:00")).toBe("2026-12-08T21:00");
    expect(toPicker("", "")).toBe("");
    expect(fromPicker("2026-12-08T21:00")).toEqual({
      date: "08-12-2026",
      time: "21:00",
    });
  });

  it("puts the dashes and colon in while typing", () => {
    expect(maskDate("08122026")).toBe("08-12-2026");
    expect(maskDate("081")).toBe("08-1");
    expect(maskDate("08-")).toBe("08");
    expect(maskTime("2100")).toBe("21:00");
    expect(maskTime("21")).toBe("21");
  });

  it("reads times to people with AM/PM", () => {
    expect(istLabel(OPEN)).toBe("Tue 8 Dec, 9:00 PM");
    expect(istLabel("2026-12-09T07:29:00.000Z")).toBe("Wed 9 Dec, 12:59 PM");
    expect(istLabel("2026-12-09T18:30:00.000Z")).toBe("Thu 10 Dec, 12:00 AM");
  });

  it("says how long", () => {
    expect(spanLabel(27 * 3_600_000)).toBe("1d 3h");
    expect(spanLabel(90 * 60_000)).toBe("1h 30m");
    expect(spanLabel(2 * 3_600_000)).toBe("2h");
    expect(spanLabel(45 * 60_000)).toBe("45m");
    expect(spanLabel(-5)).toBe("0m");
  });

  it("flags a window that can't be right", () => {
    const now = Date.parse("2026-12-06T12:00:00Z");
    const end = "2026-12-09T18:29:00.000Z";
    expect(windowProblem(OPEN, end, now)).toEqual({});
    expect(windowProblem(end, OPEN, now).error).toBeDefined();
    expect(windowProblem(OPEN, OPEN, now).error).toBeDefined();
    expect(
      windowProblem("2026-12-05T10:00:00Z", "2026-12-05T12:00:00Z", now).warn,
    ).toContain("over");
    expect(windowProblem(OPEN, "2026-12-08T16:00:00.000Z", now).warn).toContain(
      "30m",
    );
  });
});
