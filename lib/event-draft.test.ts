import { describe, expect, test } from "bun:test";
import { type EventDraft, eventDraftErrors } from "./event-draft";

const ok: EventDraft = {
  title: "CTF",
  eventDate: "2027-01-12T08:38",
  registrationDeadline: "",
  capacity: "",
  schema: [],
};

describe("eventDraftErrors", () => {
  test("a complete draft has no errors", () => {
    expect(eventDraftErrors(ok)).toEqual({});
    expect(
      eventDraftErrors({
        ...ok,
        capacity: "60",
        registrationDeadline: ok.eventDate,
      }),
    ).toEqual({});
  });

  test("reports every missing field at once", () => {
    const e = eventDraftErrors({ ...ok, title: "  ", eventDate: "" });
    expect(Object.keys(e).sort()).toEqual(["eventDate", "title"]);
  });

  test("the deadline can't be after the event", () => {
    const e = eventDraftErrors({
      ...ok,
      registrationDeadline: "2027-01-12T08:39",
    });
    expect(e.registrationDeadline).toBeDefined();
  });

  test("capacity must be a whole number from 1", () => {
    for (const capacity of ["0", "-3", "1.5", "abc"])
      expect(eventDraftErrors({ ...ok, capacity }).capacity).toBeDefined();
  });

  test("a question without a label is an error", () => {
    const e = eventDraftErrors({
      ...ok,
      schema: [{ id: "q", type: "short_text", label: " ", required: false }],
    });
    expect(e.questions).toBeDefined();
  });
});
