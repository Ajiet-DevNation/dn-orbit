import { describe, expect, it } from "bun:test";
import {
  orderForDisplay,
  registrationClosed,
  registrationClosesAt,
} from "./event-order";

// `now` is always injected so these assertions do not rot as the clock moves.
const NOW = new Date("2026-07-30T12:00:00.000Z");

const ev = (label: string, iso: string) => ({
  label,
  eventDate: new Date(iso),
});

describe("orderForDisplay", () => {
  it("puts upcoming events first, soonest first", () => {
    const out = orderForDisplay(
      [
        ev("october", "2026-10-03T16:00:00Z"),
        ev("august", "2026-08-08T11:00:00Z"),
        ev("september", "2026-09-15T09:15:00Z"),
      ],
      NOW,
    );
    expect(out.map((e) => e.label)).toEqual(["august", "september", "october"]);
  });

  it("puts past events after upcoming ones, most recent first", () => {
    const out = orderForDisplay(
      [
        ev("february", "2026-02-14T10:00:00Z"),
        ev("july-past", "2026-07-18T09:00:00Z"),
        ev("august", "2026-08-08T11:00:00Z"),
        ev("april", "2026-04-11T09:30:00Z"),
      ],
      NOW,
    );
    // This is the case that matters: the announcement strip slices the first N,
    // and February must never be one of them while August is pending.
    expect(out.map((e) => e.label)).toEqual([
      "august",
      "july-past",
      "april",
      "february",
    ]);
  });

  it("treats an event starting exactly now as upcoming", () => {
    const out = orderForDisplay(
      [ev("yesterday", "2026-07-29T12:00:00Z"), ev("now", NOW.toISOString())],
      NOW,
    );
    expect(out.map((e) => e.label)).toEqual(["now", "yesterday"]);
  });

  it("handles all-past and all-upcoming inputs", () => {
    const allPast = orderForDisplay(
      [ev("a", "2026-01-01T00:00:00Z"), ev("b", "2026-06-01T00:00:00Z")],
      NOW,
    );
    expect(allPast.map((e) => e.label)).toEqual(["b", "a"]);

    const allFuture = orderForDisplay(
      [ev("a", "2027-01-01T00:00:00Z"), ev("b", "2026-09-01T00:00:00Z")],
      NOW,
    );
    expect(allFuture.map((e) => e.label)).toEqual(["b", "a"]);
  });

  it("returns an empty array unchanged", () => {
    expect(orderForDisplay([], NOW)).toEqual([]);
  });

  it("does not mutate the input array's order", () => {
    const input = [
      ev("february", "2026-02-14T10:00:00Z"),
      ev("august", "2026-08-08T11:00:00Z"),
    ];
    orderForDisplay(input, NOW);
    expect(input.map((e) => e.label)).toEqual(["february", "august"]);
  });
});

describe("registrationClosesAt", () => {
  const eventDate = new Date("2026-08-10T10:00:00.000Z");

  it("uses the deadline when it falls before the event", () => {
    const deadline = new Date("2026-08-08T23:59:00.000Z");
    expect(
      registrationClosesAt({ eventDate, registrationDeadline: deadline }),
    ).toEqual(deadline);
  });

  it("falls back to the event start when no deadline is set", () => {
    expect(
      registrationClosesAt({ eventDate, registrationDeadline: null }),
    ).toEqual(eventDate);
  });

  it("never stays open past the event, even with a later deadline", () => {
    const late = new Date("2027-01-01T00:00:00.000Z");
    expect(
      registrationClosesAt({ eventDate, registrationDeadline: late }),
    ).toEqual(eventDate);
  });
});

describe("registrationClosed", () => {
  // Stored as the organizer's IST wall clock carried in UTC (event-format.ts):
  // "5 PM on Dec 9" is saved as 17:00Z and means 11:30Z in real time.
  const event = {
    eventDate: new Date("2026-12-11T11:00:00.000Z"),
    registrationDeadline: new Date("2026-12-09T17:00:00.000Z"),
  };

  it("closes at the IST time the page shows, not 5.5 hours later", () => {
    expect(registrationClosed(event, new Date("2026-12-09T11:29:59Z"))).toBe(
      false,
    );
    expect(registrationClosed(event, new Date("2026-12-09T11:30:01Z"))).toBe(
      true,
    );
    // The old check stayed open until 17:00Z (10:30 PM IST).
    expect(registrationClosed(event, new Date("2026-12-09T16:00:00Z"))).toBe(
      true,
    );
  });

  it("closes at the event start when there is no deadline", () => {
    const noDeadline = { ...event, registrationDeadline: null };
    // 11:00 AM IST on Dec 11 = 05:30Z.
    expect(
      registrationClosed(noDeadline, new Date("2026-12-11T05:29:00Z")),
    ).toBe(false);
    expect(
      registrationClosed(noDeadline, new Date("2026-12-11T05:31:00Z")),
    ).toBe(true);
  });
});
