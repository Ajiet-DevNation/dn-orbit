import { describe, expect, test } from "bun:test";
import { pickAllowlistRow, verifiedEmails } from "./allowlist";

describe("verifiedEmails", () => {
  test("drops unverified addresses, puts primary first, lowercases", () => {
    expect(
      verifiedEmails([
        { email: "victim@ajiet.edu.in", primary: true, verified: false },
        { email: "Side@Mail.com", primary: false, verified: true },
        { email: "Main@Mail.com", primary: true, verified: true },
      ]),
    ).toEqual(["main@mail.com", "side@mail.com"]);
  });

  test("garbage in, nothing out", () => {
    expect(verifiedEmails(null)).toEqual([]);
    expect(verifiedEmails({ message: "Bad credentials" })).toEqual([]);
    expect(verifiedEmails([{ email: "a@b.c" }])).toEqual([]);
  });
});

describe("pickAllowlistRow", () => {
  test("a row bound to another GitHub account never matches", () => {
    expect(pickAllowlistRow([{ id: "a", githubId: "111" }], "999")).toBe(null);
  });

  test("own bound row wins over an unclaimed one", () => {
    const rows = [
      { id: "free", githubId: null },
      { id: "mine", githubId: "999" },
    ];
    expect(pickAllowlistRow(rows, "999")?.id).toBe("mine");
  });

  test("an unclaimed invite can be used", () => {
    expect(
      pickAllowlistRow(
        [
          { id: "taken", githubId: "111" },
          { id: "free", githubId: null },
        ],
        "999",
      )?.id,
    ).toBe("free");
  });
});
