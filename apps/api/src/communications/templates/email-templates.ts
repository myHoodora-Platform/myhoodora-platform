/**
 * Transactional email templates. Plain HTML (inline styles for email
 * clients) + a text part. Every dynamic value is escaped.
 */

const TEAL = "#147C73";

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const ACCOUNT_FOOTER = "You're getting this because you have a myHoodora account. Choose which emails you get in Settings → Notifications.";

/**
 * Who sent it, at the foot of every email (docs/compliance/ndpa.md §5). These are all service emails,
 * except newsEmail, which only goes to people who said yes and carries an unsubscribe link.
 */
const SENDER = "Sent by myHoodora, the neighbourhood network for Nigeria · hello@myhoodora.com";

/** `footerHtml`: markup for under the footer, already escaped by the caller (news emails' links). */
function layout(preheader: string, body: string, footer = ACCOUNT_FOOTER, footerHtml = ""): string {
  return `<!doctype html><html><body style="margin:0;background:#f4f5f4;font-family:Arial,Helvetica,sans-serif;color:#171717">
<span style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td style="font-size:22px;font-weight:bold;color:${TEAL};padding-bottom:16px">myHoodora</td></tr>
<tr><td style="font-size:15px;line-height:1.6">${body}</td></tr>
<tr><td style="padding-top:28px;font-size:12px;color:#737373;line-height:1.5">${esc(footer)}${footerHtml}<br>${esc(SENDER)}</td></tr>
</table></td></tr></table></body></html>`;
}

function button(href: string, label: string): string {
  return `<p style="margin:24px 0"><a href="${esc(href)}" style="background:${TEAL};color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px;display:inline-block">${esc(label)}</a></p>`;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export function welcomeVerifyEmail(p: { name?: string; verifyUrl?: string }): RenderedEmail {
  const hi = p.name ? `Hi ${esc(p.name.split(" ")[0]!)},` : "Hi neighbour,";
  const verify = p.verifyUrl
    ? `<p>First, please confirm this is your email address:</p>${button(p.verifyUrl, "Verify my email")}<p style="font-size:13px;color:#737373">This link works once and expires in 24 hours. If you didn't sign up, you can ignore this email.</p>`
    : "";
  return {
    subject: p.verifyUrl ? "Welcome to myHoodora: please verify your email" : "Welcome to myHoodora",
    html: layout(
      "Welcome to your neighbourhood network.",
      `<p>${hi}</p><p>Welcome to myHoodora, the place where neighbours help each other, stay safe and grow together.</p>${verify}<p>Next, confirm your address in the app to join your Hood and see what's happening on your street.</p>`,
    ),
    text: `${p.name ? `Hi ${p.name.split(" ")[0]},` : "Hi neighbour,"}\n\nWelcome to myHoodora.\n\n${p.verifyUrl ? `Verify your email (link expires in 24 hours):\n${p.verifyUrl}\n\n` : ""}Next, confirm your address in the app to join your Hood.\n\n${SENDER}`,
  };
}

export function verifyEmail(p: { name?: string; verifyUrl: string }): RenderedEmail {
  return {
    subject: "Verify your email for myHoodora",
    html: layout(
      "Confirm your email address.",
      `<p>${p.name ? `Hi ${esc(p.name.split(" ")[0]!)},` : "Hi,"}</p><p>Tap the button to confirm this is your email address.</p>${button(p.verifyUrl, "Verify my email")}<p style="font-size:13px;color:#737373">This link works once and expires in 24 hours. If you didn't ask for it, ignore this email.</p>`,
    ),
    text: `Verify your email for myHoodora (expires in 24 hours):\n${p.verifyUrl}\n\nIf you didn't ask for this, ignore this email.\n\n${SENDER}`,
  };
}

export function accountActionEmail(p: { name?: string; headline: string; detail: string; helpUrl: string }): RenderedEmail {
  return {
    subject: p.headline,
    html: layout(p.headline, `<p>${p.name ? `Hi ${esc(p.name.split(" ")[0]!)},` : "Hi,"}</p><p>${esc(p.detail)}</p>${button(p.helpUrl, "Read the community guidelines")}`),
    text: `${p.headline}\n\n${p.detail}\n\n${p.helpUrl}\n\n${SENDER}`,
  };
}

/**
 * General message: a greeting, a few plain-text paragraphs (escaped, line
 * breaks kept) and an optional button. Used for support replies, business
 * application updates and public-form confirmations.
 */
export function messageEmail(p: {
  subject: string;
  name?: string;
  paragraphs: string[];
  cta?: { href: string; label: string };
  /** Why they're receiving it (public forms have no account). */
  footer?: string;
}): RenderedEmail {
  const hi = p.name ? `Hi ${p.name.split(" ")[0]},` : "Hi,";
  const html = p.paragraphs.map((t) => `<p>${esc(t).replace(/\n/g, "<br>")}</p>`).join("");
  return {
    subject: p.subject,
    html: layout(p.paragraphs[0]?.slice(0, 90) ?? p.subject, `<p>${esc(hi)}</p>${html}${p.cta ? button(p.cta.href, p.cta.label) : ""}`, p.footer),
    text: `${hi}\n\n${p.paragraphs.join("\n\n")}${p.cta ? `\n\n${p.cta.label}: ${p.cta.href}` : ""}\n\n— The myHoodora team\n\n${SENDER}`,
  };
}

/**
 * News or a greeting to someone who said yes to them (news-emails/news-emails.service.ts). `body` is
 * what staff typed: blank lines make paragraphs. Always ends with the unsubscribe link.
 */
export function newsEmail(p: { subject: string; name?: string; body: string; cta: { href: string; label: string }; unsubscribeUrl: string; settingsUrl: string }): RenderedEmail {
  const hi = p.name ? `Hi ${p.name.split(" ")[0]},` : "Hi neighbour,";
  const paragraphs = p.body.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean);
  const link = (href: string, label: string) => `<a href="${esc(href)}" style="color:#525252;text-decoration:underline">${esc(label)}</a>`;
  const why = "You're getting this because you said yes to news from myHoodora.";
  return {
    subject: p.subject,
    html: layout(
      paragraphs[0]?.slice(0, 90) ?? p.subject,
      `<h1 style="font-size:20px;line-height:1.3;margin:0 0 16px">${esc(p.subject)}</h1><p>${esc(hi)}</p>${paragraphs.map((t) => `<p>${esc(t).replace(/\n/g, "<br>")}</p>`).join("")}${button(p.cta.href, p.cta.label)}`,
      why,
      `<br>${link(p.unsubscribeUrl, "Unsubscribe")} · ${link(p.settingsUrl, "Email settings")}`,
    ),
    text: `${p.subject}\n\n${hi}\n\n${paragraphs.join("\n\n")}\n\n${p.cta.label}: ${p.cta.href}\n\n${why}\nUnsubscribe: ${p.unsubscribeUrl}\n\n${SENDER}`,
  };
}

const firstName = (name?: string) => (name ? name.split(" ")[0]! : undefined);
const muted = (href: string, label: string) => `<a href="${esc(href)}" style="color:#525252;text-decoration:underline">${esc(label)}</a>`;

/**
 * A message still unread 30 minutes on, and they haven't opened myHoodora since (nudges/message-emails.service.ts).
 * The words of a private message stay in the app: the email says who wrote, not what.
 */
export function messageWaitingEmail(p: { name?: string; from: string; group?: string; count: number; href: string; settingsUrl: string }): RenderedEmail {
  const hi = firstName(p.name) ? `Hi ${firstName(p.name)},` : "Hi,";
  const what = p.count > 1 ? `${p.count} new messages` : "a new message";
  const where = p.group ? ` in ${p.group}` : "";
  const subject = p.group ? `New messages in ${p.group}` : `${p.from} sent you ${p.count > 1 ? "messages" : "a message"} on myHoodora`;
  const footer = "You're getting this because a message waited 30 minutes. At most one email a day per conversation.";
  return {
    subject,
    html: layout(
      `${p.from} is waiting for your reply.`,
      `<p>${esc(hi)}</p><p>You have ${esc(what)} from <strong>${esc(p.from)}</strong>${esc(where)}.</p>${button(p.href, "Read and reply")}`,
      footer,
      `<br>${muted(p.settingsUrl, "Email settings")}`,
    ),
    text: `${hi}\n\nYou have ${what} from ${p.from}${where}.\n\nRead and reply: ${p.href}\n\n${footer}\nEmail settings: ${p.settingsUrl}\n\n${SENDER}`,
  };
}

/** An urgent alert in their Hood, for someone who hasn't opened myHoodora since it was posted. */
export function urgentAlertEmail(p: { name?: string; alertCategory: string; hood?: string; message: string; href: string; settingsUrl: string }): RenderedEmail {
  const hi = firstName(p.name) ? `Hi ${firstName(p.name)},` : "Hi,";
  const kind = p.alertCategory.charAt(0).toUpperCase() + p.alertCategory.slice(1);
  const where = p.hood ? ` in ${p.hood}` : " in your Hood";
  const subject = `Urgent ${p.alertCategory} alert${where}`;
  const quote = p.message.length > 400 ? `${p.message.slice(0, 399)}…` : p.message;
  const footer = "You're getting this because urgent alerts are on in Settings → Notifications and you hadn't seen this one in the app.";
  return {
    subject,
    html: layout(
      quote.slice(0, 90),
      `<p>${esc(hi)}</p><p style="margin:0 0 8px;font-weight:bold;color:#b42318">${esc(kind)} alert${esc(where)}</p><p style="border-left:4px solid #b42318;padding:4px 0 4px 12px;margin:0">${esc(quote).replace(/\n/g, "<br>")}</p>${button(p.href, "See the alert")}<p style="font-size:13px;color:#737373">In an emergency, call 112.</p>`,
      footer,
      `<br>${muted(p.settingsUrl, "Email settings")}`,
    ),
    text: `${hi}\n\n${kind} alert${where}:\n\n${quote}\n\nSee the alert: ${p.href}\n\nIn an emergency, call 112.\n\n${footer}\nEmail settings: ${p.settingsUrl}\n\n${SENDER}`,
  };
}

export interface DigestLine {
  title: string;
  /** Small grey line under it: "Alert · 4 comments", "Sat 21 Dec, 4 pm · Ikeja". */
  meta?: string;
  href: string;
}

/** The daily or weekly neighbourhood digest (nudges/digest.service.ts). Never sent empty. */
export function digestEmail(p: {
  name?: string;
  hood: string;
  frequency: "daily" | "weekly";
  posts: DigestLine[];
  events: DigestLine[];
  freeItems: DigestLine[];
  activity: DigestLine[];
  feedUrl: string;
  unsubscribeUrl: string;
  settingsUrl: string;
}): RenderedEmail {
  const hi = firstName(p.name) ? `Hi ${firstName(p.name)},` : "Hi neighbour,";
  const period = p.frequency === "weekly" ? "this week" : "today";
  // Inboxes show about 60 characters: the Hood and the start of its top post, cut at a word.
  const top = p.posts[0]?.title.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
  const room = 60 - p.hood.length - 2;
  const short = top && top.length > room ? `${top.slice(0, room).replace(/\s+\S*$/, "")}…` : top;
  const subject = short ? `${p.hood}: ${short}` : `What's happening in ${p.hood} ${period}`;
  const section = (heading: string, lines: DigestLine[]) =>
    lines.length
      ? `<p style="margin:24px 0 8px;font-size:13px;font-weight:bold;letter-spacing:.04em;text-transform:uppercase;color:#525252">${esc(heading)}</p>${lines
          .map(
            (l) =>
              `<p style="margin:0 0 12px"><a href="${esc(l.href)}" style="color:#171717;font-weight:bold;text-decoration:none">${esc(l.title)}</a>${l.meta ? `<br><span style="font-size:13px;color:#737373">${esc(l.meta)}</span>` : ""}</p>`,
          )
          .join("")}`
      : "";
  const textSection = (heading: string, lines: DigestLine[]) =>
    lines.length ? `\n\n${heading.toUpperCase()}\n${lines.map((l) => `- ${l.title}${l.meta ? ` (${l.meta})` : ""}\n  ${l.href}`).join("\n")}` : "";
  const why = `You're getting this ${p.frequency} digest because it's on in Settings → Notifications.`;
  const sections: [string, DigestLine[]][] = [
    ["For you", p.activity],
    [`Top in ${p.hood}`, p.posts],
    ["Coming up", p.events],
    ["Free nearby", p.freeItems],
  ];
  return {
    subject,
    html: layout(
      `What your neighbours shared ${period}.`,
      `<p>${esc(hi)}</p><p>Here's what's happening in <strong>${esc(p.hood)}</strong> ${esc(period)}.</p>${sections.map(([h, l]) => section(h, l)).join("")}${button(p.feedUrl, "Open myHoodora")}`,
      why,
      `<br>${muted(p.unsubscribeUrl, "Stop these digests")} · ${muted(p.settingsUrl, "Email settings")}`,
    ),
    text: `${hi}\n\nHere's what's happening in ${p.hood} ${period}.${sections.map(([h, l]) => textSection(h, l)).join("")}\n\nOpen myHoodora: ${p.feedUrl}\n\n${why}\nStop these digests: ${p.unsubscribeUrl}\nEmail settings: ${p.settingsUrl}\n\n${SENDER}`,
  };
}
