import { describe, expect, test } from "bun:test";
import {
  type TeamDecisionMailInput,
  type TeamMailInput,
  teamDecisionMail,
  teamRegistrationMail,
} from "./team-mail";

const base: TeamMailInput = {
  name: "Asha",
  eventTitle: "Capture The Flag 2.0",
  date: "DEC 03, 2026",
  time: "11:00 AM",
  location: "Room 426",
  eventUrl: "https://www.devnation.club/events/e1/register",
  role: "created",
  teamName: "Byte Me",
  code: "K7QX-29MD",
  members: ["Asha"],
  minSize: 4,
  maxSize: 6,
  sizeLabel: "4–6 members",
  matchValue: "CSE",
  organizersPick: false,
};

describe("teamRegistrationMail", () => {
  test("creator mail carries the code, the team and the rules", () => {
    const m = teamRegistrationMail(base);
    expect(m.subject).toContain("K7QX-29MD");
    expect(m.text).toStartWith("Hi Asha,");
    expect(m.text).toContain("Team invite code: K7QX-29MD");
    expect(m.text).toContain('Your team "Byte Me" is set up');
    expect(m.text).toContain("4–6 members, all from CSE");
    expect(m.html).toContain("K7QX-29MD");
  });

  test("joiner mail lists every member and what the team still needs", () => {
    const m = teamRegistrationMail({
      ...base,
      name: "Ravi",
      role: "joined",
      members: ["Asha", "Meera", "Ravi"],
    });
    expect(m.subject).toContain('you joined team "Byte Me"');
    expect(m.text).toContain('You joined "Byte Me"');
    expect(m.text).toContain("(3 of 6, needs 1 more to compete)");
    expect(m.text).toContain("1. Asha\n2. Meera\n3. Ravi");
    expect(m.html).toContain("Meera");
    expect(m.html).toContain("Ravi <span");
  });

  test("links the event page and drops join steps once the team is full", () => {
    const open = teamRegistrationMail(base);
    expect(open.html).toContain(
      'href="https://www.devnation.club/events/e1/register"',
    );
    expect(open.html).toContain("HOW TEAMMATES JOIN");
    const full = teamRegistrationMail({
      ...base,
      members: ["a", "b", "c", "d", "e", "Asha"],
    });
    expect(full.text).toContain("(6 of 6, full)");
    expect(full.html).not.toContain("HOW TEAMMATES JOIN");
  });

  test("leaves out the shared-answer rule when the event has none", () => {
    const m = teamRegistrationMail({ ...base, matchValue: null });
    expect(m.text).toContain("Teams need 4–6 members.");
    expect(m.text).not.toContain("all from");
  });

  test("says a place isn't guaranteed only when the organizers pick teams", () => {
    const four = { ...base, members: ["a", "b", "c", "Asha"] };
    const open = teamRegistrationMail(four);
    expect(open.text).toContain("ready to compete");
    expect(open.text).not.toContain("shortlist");
    const picked = teamRegistrationMail({ ...four, organizersPick: true });
    expect(picked.text).not.toContain("ready to compete");
    expect(picked.text).toContain("doesn't guarantee a place");
    expect(picked.html).toContain("doesn&#39;t guarantee a place");
  });

  test("escapes registrant text in HTML but keeps it raw in plain text", () => {
    const m = teamRegistrationMail({ ...base, name: "<b>x</b>" });
    expect(m.html).not.toContain("<b>x</b>");
    expect(m.html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(m.text).toContain("<b>x</b>");
  });
});

describe("teamDecisionMail", () => {
  const input: TeamDecisionMailInput = {
    name: "Asha",
    decision: "shortlisted",
    eventTitle: "Capture The Flag 2.0",
    date: "DEC 10, 2026",
    time: "11:00 AM",
    location: "Room 426",
    eventUrl: "https://www.devnation.club/events/e1/register",
    teamName: "Byte Me",
    members: ["Asha", "Ravi"],
  };

  test("shortlisted mail says so and carries the event details", () => {
    const m = teamDecisionMail(input);
    expect(m.subject).toBe(
      'Capture The Flag 2.0: team "Byte Me" is shortlisted',
    );
    expect(m.text).toStartWith("Hi Asha,\n\nCongratulations!");
    expect(m.text).toContain("When: DEC 10, 2026 · 11:00 AM");
    expect(m.text).toContain("Where: Room 426");
    expect(m.text).toContain("1. Asha\n2. Ravi");
    expect(m.html).toContain("SHORTLISTED");
  });

  test("waiting list mail never reads as a place", () => {
    const m = teamDecisionMail({ ...input, decision: "waitlisted" });
    expect(m.subject).toContain("is on the waiting list");
    expect(m.text).toContain("doesn't have a place right now");
    expect(m.text).not.toContain("Congratulations");
    expect(m.text).not.toContain("shortlisted");
    expect(m.html).not.toContain("Congratulations");
  });

  test("leaves out the venue when there is none", () => {
    const m = teamDecisionMail({ ...input, location: null });
    expect(m.text).not.toContain("Where:");
    expect(m.html).not.toContain("VENUE");
  });

  test("escapes names in HTML", () => {
    const m = teamDecisionMail({
      ...input,
      name: "<b>x</b>",
      members: ["<i>y</i>"],
    });
    expect(m.html).not.toContain("<b>x</b>");
    expect(m.html).not.toContain("<i>y</i>");
  });
});
