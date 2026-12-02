// Emails for team events. The confirmation a registrant gets after signing up:
// the team creator's copy is how they get the invite code back if they lose the
// success screen. And the one every member gets when an admin shortlists or
// waitlists their team. Pure, so it is unit-tested; sending is lib/mail.ts.

import {
  escapeHtml,
  MAIL_COLORS,
  mailButton,
  mailLabel,
  mailShell,
  SITE_URL,
} from "./mail";
import type { TeamDecision } from "./teams";

export interface TeamMailInput {
  name: string;
  eventTitle: string;
  /** e.g. "DEC 03, 2026" */
  date: string;
  /** e.g. "11:00 AM" */
  time: string;
  location: string | null;
  /** The event's register page: teammates join from here. */
  eventUrl: string;
  role: "created" | "joined";
  teamName: string;
  /** Display form, e.g. "K7QX-29MD". */
  code: string;
  /** Member names, this registrant last. */
  members: string[];
  minSize: number;
  maxSize: number;
  /** e.g. "4–6 members" */
  sizeLabel: string;
  /** What every member shares, e.g. "CSE"; null when the event has no rule. */
  matchValue: string | null;
  /** True when the organizers choose which teams compete. */
  organizersPick: boolean;
}

const C = MAIL_COLORS;
const label = mailLabel;

/** One "DATE  DEC 03, 2026" line of an event table. */
const detail = (k: string, v: string) =>
  `<tr><td style="padding:6px 0;width:72px;font-size:11px;letter-spacing:2px;color:${C.muted};vertical-align:top">${k}</td><td style="padding:6px 0;font-size:14px;color:${C.white}">${escapeHtml(v)}</td></tr>`;

export function teamRegistrationMail(i: TeamMailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const size = i.members.length;
  const missing = Math.max(0, i.minSize - size);
  const rule = `Teams need ${i.sizeLabel}${i.matchValue ? `, all from ${i.matchValue}` : ""}.`;
  const status =
    missing > 0
      ? `needs ${missing} more to compete`
      : size >= i.maxSize
        ? "full"
        : i.organizersPick
          ? "has enough members"
          : "ready to compete";
  const next = i.organizersPick
    ? "Registering doesn't guarantee a place. The organizers will shortlist teams and email every member."
    : null;
  const lead =
    i.role === "created"
      ? `Your team "${i.teamName}" is set up for ${i.eventTitle}. Share the invite code below with your teammates.`
      : `You joined "${i.teamName}" for ${i.eventTitle}. Bring in more teammates with the invite code below.`;
  const steps = [
    "Open the event page (link below).",
    "Register with their own details.",
    "Pick JOIN A TEAM and type the invite code.",
  ];

  const subject =
    i.role === "created"
      ? `${i.eventTitle}: team "${i.teamName}" is set up (code ${i.code})`
      : `${i.eventTitle}: you joined team "${i.teamName}"`;

  const text = [
    `Hi ${i.name},`,
    lead,
    `Team invite code: ${i.code}`,
    [
      `When: ${i.date} · ${i.time}`,
      ...(i.location ? [`Where: ${i.location}`] : []),
    ].join("\n"),
    [
      `Team "${i.teamName}" (${size} of ${i.maxSize}, ${status}):`,
      ...i.members.map((m, n) => `${n + 1}. ${m}`),
    ].join("\n"),
    [
      "How teammates join:",
      ...steps.map((s, n) => `${n + 1}. ${s}`),
      rule,
    ].join("\n"),
    ...(next ? [next] : []),
    `Event page: ${i.eventUrl}`,
    "— Team DevNation",
    SITE_URL,
  ].join("\n\n");

  const e = escapeHtml;
  const memberRows = i.members
    .map(
      (m, n) =>
        `<tr><td style="padding:10px 14px;border-top:${n ? `1px solid ${C.line}` : "0"};font-size:12px;color:${C.brandLight};width:28px">${String(n + 1).padStart(2, "0")}</td><td style="padding:10px 14px 10px 0;border-top:${n ? `1px solid ${C.line}` : "0"};font-size:14px;color:${C.white}">${e(m)}${n === size - 1 ? ` <span style="font-size:11px;color:${C.muted}">(you)</span>` : ""}</td></tr>`,
    )
    .join("");

  const html = mailShell({
    title: subject,
    preheader: `Team invite code: ${i.code}`,
    rows: `<tr><td style="padding:32px 28px 8px">
${label(i.role === "created" ? "TEAM CREATED" : "TEAM JOINED")}
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${C.white};font-weight:bold">Hi ${e(i.name)}, you&#39;re registered.</h1>
<p style="margin:0;font-size:14px;line-height:1.7">${e(lead)}</p>
</td></tr>
<tr><td style="padding:24px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};border:2px dashed ${C.brand}"><tr><td align="center" style="padding:22px 12px">
${label("TEAM INVITE CODE")}
<p style="margin:0;font-size:34px;line-height:1.2;font-weight:bold;letter-spacing:6px;color:${C.white}">${e(i.code)}</p>
</td></tr></table>
</td></tr>
<tr><td style="padding:0 28px 8px">
${label("EVENT")}
<p style="margin:0 0 8px;font-size:17px;color:${C.white};font-weight:bold">${e(i.eventTitle)}</p>
<table role="presentation" cellpadding="0" cellspacing="0">${detail("DATE", i.date)}${detail("TIME", i.time)}${i.location ? detail("VENUE", i.location) : ""}</table>
</td></tr>
<tr><td style="padding:24px 28px 8px">
${label(`TEAM ${e(i.teamName.toUpperCase())} · ${size} / ${i.maxSize}`)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid ${C.line}">${memberRows}</table>
<p style="margin:10px 0 0;font-size:12px;color:${missing > 0 ? C.warn : C.brandLight}">${e(status.toUpperCase())}</p>
${next ? `<p style="margin:10px 0 0;font-size:12px;line-height:1.6;color:${C.muted}">${e(next)}</p>` : ""}
</td></tr>
${
  size >= i.maxSize
    ? ""
    : `<tr><td style="padding:24px 28px 8px">
${label("HOW TEAMMATES JOIN")}
${steps.map((s, n) => `<p style="margin:0 0 6px;font-size:13px;line-height:1.6"><span style="color:${C.brandLight}">${n + 1}.</span> ${e(s)}</p>`).join("\n")}
<p style="margin:10px 0 0;font-size:12px;color:${C.muted}">${e(rule)}</p>
</td></tr>`
}
${mailButton(i.eventUrl, "OPEN EVENT PAGE")}`,
    footerNote: `You got this because you registered for ${i.eventTitle}.`,
  });

  return { subject, text, html };
}

export interface TeamDecisionMailInput {
  name: string;
  decision: TeamDecision;
  eventTitle: string;
  date: string;
  time: string;
  location: string | null;
  eventUrl: string;
  teamName: string;
  /** Every member's name, in sign-up order. */
  members: string[];
}

const DECISION: Record<
  TeamDecision,
  { label: string; heading: string; subject: string; next: string[] }
> = {
  shortlisted: {
    label: "SHORTLISTED",
    heading: "your team is in!",
    subject: "is shortlisted",
    next: [
      "Your team has a place. Be at the venue before the start time with your whole team.",
      "The team is now final: nobody else can join it with the invite code.",
    ],
  },
  waitlisted: {
    label: "WAITING LIST",
    heading: "your team is on the waiting list.",
    subject: "is on the waiting list",
    next: [
      "Your team doesn't have a place right now. If one opens up and we pick your team, we'll email every member.",
      "The team is locked while it waits: nobody else can join it with the invite code.",
    ],
  },
};

export function teamDecisionMail(i: TeamDecisionMailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const d = DECISION[i.decision];
  const good = i.decision === "shortlisted";
  const subject = `${i.eventTitle}: team "${i.teamName}" ${d.subject}`;
  const lead = `Your team "${i.teamName}" ${d.subject} for ${i.eventTitle}.`;

  const text = [
    `Hi ${i.name},`,
    good ? `Congratulations! ${lead}` : lead,
    ...d.next,
    [
      `When: ${i.date} · ${i.time}`,
      ...(i.location ? [`Where: ${i.location}`] : []),
    ].join("\n"),
    [
      `Team "${i.teamName}":`,
      ...i.members.map((m, n) => `${n + 1}. ${m}`),
    ].join("\n"),
    `Event page: ${i.eventUrl}`,
    "— Team DevNation",
    SITE_URL,
  ].join("\n\n");

  const e = escapeHtml;
  const html = mailShell({
    title: subject,
    preheader: lead,
    rows: `<tr><td style="padding:32px 28px 8px">
${label(d.label)}
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${C.white};font-weight:bold">Hi ${e(i.name)}, ${e(d.heading)}</h1>
<p style="margin:0;font-size:14px;line-height:1.7">${e(good ? `Congratulations! ${lead}` : lead)}</p>
</td></tr>
<tr><td style="padding:24px 28px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page};border:2px ${good ? "dashed" : "solid"} ${good ? C.brand : C.line}"><tr><td style="padding:20px 22px">
${label("WHAT HAPPENS NEXT")}
${d.next.map((l) => `<p style="margin:0 0 8px;font-size:14px;line-height:1.7;color:${C.white}">${e(l)}</p>`).join("\n")}
</td></tr></table>
</td></tr>
<tr><td style="padding:24px 28px 8px">
${label("EVENT")}
<p style="margin:0 0 8px;font-size:17px;color:${C.white};font-weight:bold">${e(i.eventTitle)}</p>
<table role="presentation" cellpadding="0" cellspacing="0">${detail("DATE", i.date)}${detail("TIME", i.time)}${i.location ? detail("VENUE", i.location) : ""}</table>
</td></tr>
<tr><td style="padding:24px 28px 8px">
${label(`TEAM ${e(i.teamName.toUpperCase())}`)}
${i.members.map((m, n) => `<p style="margin:0 0 6px;font-size:14px;color:${C.white}"><span style="color:${C.brandLight}">${String(n + 1).padStart(2, "0")}</span> ${e(m)}</p>`).join("\n")}
</td></tr>
${mailButton(i.eventUrl, "OPEN EVENT PAGE")}`,
    footerNote: `You got this because your team registered for ${i.eventTitle}.`,
  });

  return { subject, text, html };
}
