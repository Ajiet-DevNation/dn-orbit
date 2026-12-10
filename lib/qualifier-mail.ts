// Emails for the CTF 2.0 qualifier: the invite every team member gets, and the
// play link for a new device. Pure, so they're unit-tested; sending is
// lib/mail.ts.

import {
  MAIL_COLORS as C,
  escapeHtml,
  mailButton,
  mailLabel,
  mailShell,
} from "./mail";

type Mail = { subject: string; text: string; html: string };

const paragraphs = (lines: string[]) =>
  lines
    .map(
      (l) =>
        `<p style="margin:0 0 12px;font-size:14px;line-height:1.7">${escapeHtml(l)}</p>`,
    )
    .join("\n");

export function qualifierInviteMail(i: {
  name: string;
  teamName: string;
  eventTitle: string;
  /** e.g. "Dec 9, 12:00 AM to Dec 10, 11:59 PM". */
  windowLabel: string;
  /** e.g. "Dec 11, 11:00 AM · Room 426". */
  eventLabel: string;
  seats: number;
  url: string;
  /** The team's password (lib/qualifier.ts teamPassword). */
  password: string;
}): Mail {
  const subject = `Pre-Flight Clearance is open: ${i.eventTitle} qualifier`;
  const lines = [
    `VAULT has raised the Perimeter. To earn one of the ${i.seats} launch slots at ${i.eventTitle}, your team "${i.teamName}" must break 5 locks in our online qualifier.`,
    `Play any time from ${i.windowLabel}, from home, on your own laptop. Any teammate can capture a lock for the whole team. Teams that start early have more time.`,
    "AI tools are allowed, but the locks are built so that only your team can open them.",
    `Heads-up: the event itself is on ${i.eventLabel}.`,
    "Open the link on the device you registered with. On another device, the page lets you email yourself a play link.",
  ];
  const passNote =
    "Each device asks for your team password once. Share it only with your teammates: it is made for your team and works for no one else.";
  const text = [
    `Hi ${i.name},`,
    ...lines,
    `Team password: ${i.password}`,
    passNote,
    i.url,
    "Good luck, Mission Control.",
    "— Team DevNation",
  ].join("\n\n");
  const html = mailShell({
    title: subject,
    preheader: lines[0],
    rows: `<tr><td style="padding:32px 28px 8px">
${mailLabel("PRE-FLIGHT CLEARANCE")}
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${C.white};font-weight:bold">Hi ${escapeHtml(i.name)}, the qualifier is open.</h1>
${paragraphs(lines)}
${mailLabel("TEAM PASSWORD")}
<p style="margin:0 0 12px;font-family:monospace;font-size:22px;letter-spacing:3px;color:${C.white};font-weight:bold">${escapeHtml(i.password)}</p>
${paragraphs([passNote])}
</td></tr>
${mailButton(i.url, "ENTER THE QUALIFIER")}
<tr><td style="padding:0 28px 24px"><p style="margin:0;font-size:12px;line-height:1.6;color:${C.muted}">Good luck, Mission Control.</p></td></tr>`,
    footerNote: `You got this because you're in a team for ${i.eventTitle}.`,
  });
  return { subject, text, html };
}

export function qualifierLinkMail(i: {
  name: string;
  eventTitle: string;
  url: string;
}): Mail {
  const subject = `Your play link: ${i.eventTitle} qualifier`;
  const lines = [
    "Open this link on the device you want to play the qualifier on. It works once, for 30 minutes.",
    "If you didn't ask for it, ignore this email.",
  ];
  const text = [`Hi ${i.name},`, ...lines, i.url, "— Team DevNation"].join(
    "\n\n",
  );
  const html = mailShell({
    title: subject,
    preheader: lines[0],
    rows: `<tr><td style="padding:32px 28px 8px">
${mailLabel("PLAY LINK")}
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${C.white};font-weight:bold">Hi ${escapeHtml(i.name)}, here's your link.</h1>
${paragraphs(lines)}
</td></tr>
${mailButton(i.url, "PLAY ON THIS DEVICE")}`,
    footerNote: `You got this because someone asked for a play link for your ${i.eventTitle} registration.`,
  });
  return { subject, text, html };
}

/** The email every member of a team the results left out gets: its final
 *  place, a thank-you, and the link to the shortlist page. */
export function qualifierNotSelectedMail(i: {
  name: string;
  teamName: string;
  eventTitle: string;
  /** The team's place on the final board; null if it never played. */
  standing: { rank: number; score: number } | null;
  /** The public shortlist page. */
  url: string;
}): Mail {
  const subject = `${i.eventTitle} qualifier: your team's result`;
  const lead = `Your team "${i.teamName}" wasn't picked for ${i.eventTitle} this time.`;
  const place = i.standing
    ? `It finished #${i.standing.rank} on the final board with ${i.standing.score} points.`
    : "It didn't capture a lock in the qualifier.";
  const lines = [
    lead,
    place,
    "Thank you for taking on VAULT. Every lock was built to make you think, and we hope you enjoyed breaking them.",
    "Watch for the next DevNation event: we'd love to see your team there.",
  ];
  const text = [
    `Hi ${i.name},`,
    ...lines,
    `The shortlisted teams: ${i.url}`,
    "— Team DevNation",
  ].join("\n\n");
  const html = mailShell({
    title: subject,
    preheader: lead,
    rows: `<tr><td style="padding:32px 28px 8px">
${mailLabel("QUALIFIER RESULT")}
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${C.white};font-weight:bold">Hi ${escapeHtml(i.name)}, thanks for playing.</h1>
${paragraphs(lines)}
</td></tr>
${mailButton(i.url, "SEE THE SHORTLIST")}`,
    footerNote: `You got this because you're in a team for ${i.eventTitle}.`,
  });
  return { subject, text, html };
}
