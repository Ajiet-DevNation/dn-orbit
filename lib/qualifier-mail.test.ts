import { describe, expect, it } from "bun:test";
import {
  qualifierInviteMail,
  qualifierLinkMail,
  qualifierNotSelectedMail,
} from "./qualifier-mail";

describe("qualifier mails", () => {
  const invite = qualifierInviteMail({
    name: "Asha <b>",
    teamName: "Root & Kits",
    eventTitle: "Capture The Flag 2.0",
    windowLabel: "9 Dec, 12:00 am to 10 Dec, 11:59 pm IST",
    eventLabel: "DEC 11, 2026 · 11:00 AM · Room 426",
    seats: 12,
    url: "https://www.devnation.club/ctf/qualifier",
    password: "K7QF-X3TM-9WRA",
  });

  it("invites with the link, the window, the seats and the event date", () => {
    expect(invite.subject).toContain("Capture The Flag 2.0");
    for (const s of [invite.text, invite.html]) {
      expect(s).toContain("https://www.devnation.club/ctf/qualifier");
      expect(s).toContain("10 Dec, 11:59 pm IST");
      expect(s).toContain("12 launch slots");
      expect(s).toContain("DEC 11, 2026");
      expect(s).toContain("K7QF-X3TM-9WRA");
    }
  });

  it("escapes names in the HTML", () => {
    expect(invite.html).not.toContain("<b>");
    expect(invite.html).toContain("Asha &lt;b&gt;");
    expect(invite.html).toContain("Root &amp; Kits");
  });

  it("sends a play link that says it's single-use", () => {
    const m = qualifierLinkMail({
      name: "Asha",
      eventTitle: "Capture The Flag 2.0",
      url: "https://www.devnation.club/ctf/qualifier/link?token=abc",
    });
    expect(m.text).toContain("link?token=abc");
    expect(m.html).toContain("link?token=abc");
    expect(m.text).toContain("30 minutes");
  });

  it("tells a left-out team its place and links the shortlist", () => {
    const base = {
      name: "Asha <b>",
      teamName: "Root & Kits",
      eventTitle: "Capture The Flag 2.0",
      url: "https://www.devnation.club/ctf/shortlisted",
    };
    const m = qualifierNotSelectedMail({
      ...base,
      standing: { rank: 17, score: 450 },
    });
    expect(m.subject).toContain("Capture The Flag 2.0");
    for (const s of [m.text, m.html]) {
      expect(s).toContain("#17 on the final board with 450 points");
      expect(s).toContain("https://www.devnation.club/ctf/shortlisted");
    }
    expect(m.text).toContain("wasn't picked");
    expect(m.html).toContain("Asha &lt;b&gt;");
    expect(m.html).toContain("Root &amp; Kits");
    expect(m.html).not.toContain("<b>");

    const idle = qualifierNotSelectedMail({ ...base, standing: null });
    expect(idle.text).toContain("didn't capture a lock");
    expect(idle.text).not.toContain("final board");
  });
});
