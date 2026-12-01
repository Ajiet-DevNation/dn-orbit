import { describe, expect, test } from "bun:test";
import { hashConfirmToken, newConfirmToken } from "./register";
import { confirmRegistrationMail } from "./registration-mail";

const url = "https://www.devnation.club/events/e1/register/verify?token=abc";

describe("confirmRegistrationMail", () => {
  test("carries the confirm link in both parts", () => {
    const m = confirmRegistrationMail({ name: "Asha", eventTitle: "CTF", url });
    expect(m.subject).toBe("Confirm your registration: CTF");
    expect(m.text).toStartWith("Hi Asha,");
    expect(m.text).toContain(url);
    expect(m.html).toContain("token=abc");
    expect(m.html).toContain("CONFIRM REGISTRATION");
  });

  test("escapes name and title in HTML", () => {
    const m = confirmRegistrationMail({
      name: "<b>x</b>",
      eventTitle: '<img src=x onerror="y">',
      url,
    });
    expect(m.html).not.toContain("<b>x</b>");
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});

describe("confirm tokens", () => {
  test("stores only a hash, and each token is fresh", () => {
    const a = newConfirmToken();
    const b = newConfirmToken();
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toBe(hashConfirmToken(a.token));
    expect(a.hash).not.toContain(a.token);
    expect(a.token.length).toBeGreaterThanOrEqual(43); // 32 random bytes
  });
});
