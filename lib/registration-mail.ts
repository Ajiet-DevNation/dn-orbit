// The email an anonymous registrant gets to confirm their address. Nothing is
// registered until they open the link (lib/register.ts). Pure, so it is
// unit-tested; sending is lib/mail.ts.

import {
  MAIL_COLORS as C,
  escapeHtml,
  mailButton,
  mailLabel,
  mailShell,
} from "./mail";

export function confirmRegistrationMail(i: {
  name: string;
  eventTitle: string;
  url: string;
}): { subject: string; text: string; html: string } {
  const subject = `Confirm your registration: ${i.eventTitle}`;
  const lines = [
    `Open the link below to confirm your spot at ${i.eventTitle}.`,
    "Your seat isn't held until you confirm, and the link works for 24 hours. Finish signing up on the device where you open it.",
    "If you didn't register, ignore this email and nothing will be saved.",
  ];
  const text = [`Hi ${i.name},`, ...lines, i.url, "— Team DevNation"].join(
    "\n\n",
  );
  const e = escapeHtml;
  const [first, ...rest] = lines;
  const html = mailShell({
    title: subject,
    preheader: first,
    rows: `<tr><td style="padding:32px 28px 8px">
${mailLabel("CONFIRM YOUR EMAIL")}
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${C.white};font-weight:bold">Hi ${e(i.name)}, one more step.</h1>
<p style="margin:0;font-size:14px;line-height:1.7">${e(first)}</p>
</td></tr>
${mailButton(i.url, "CONFIRM REGISTRATION")}
<tr><td style="padding:0 28px 24px">
${rest.map((l) => `<p style="margin:0 0 8px;font-size:12px;line-height:1.6;color:${C.muted}">${e(l)}</p>`).join("\n")}
</td></tr>`,
    footerNote: `You got this because someone registered this address for ${i.eventTitle}.`,
  });
  return { subject, text, html };
}
