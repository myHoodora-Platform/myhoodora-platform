/**
 * What a page says about itself for a preview card: Open Graph first (`og:title`…), then Twitter's
 * card tags, then the plain `<title>` and description, as Facebook, WhatsApp and Slack read them.
 * Only the `<head>` is read; nothing in the page is run.
 */

export interface PageSummary {
  title: string;
  description?: string;
  /** Always https, made absolute against the page. */
  image?: string;
  /** What the site calls itself, when it says. */
  siteName?: string;
}

export const MAX_TITLE = 160;
export const MAX_DESCRIPTION = 300;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", naira: "₦" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? whole;
  });
}

/** One line, no control characters, no more than `max` characters (cut at a word, with "…"). */
export function tidy(s: string | undefined, max: number): string | undefined {
  if (!s) return undefined;
  // eslint-disable-next-line no-control-regex -- control characters are exactly what this removes
  const one = decodeEntities(s).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g, " ").replace(/\s+/g, " ").trim();
  if (!one) return undefined;
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–—-]+$/, "")}…`;
}

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-z_:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) out[m[1]!.toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? "";
  return out;
}

/** The summary, or null when the page gives nothing to show but its address. */
export function parsePage(html: string, pageUrl: string): PageSummary | null {
  const headEnd = html.search(/<\/head\s*>|<body[\s>]/i);
  const head = (headEnd > 0 ? html.slice(0, headEnd) : html.slice(0, 200_000)).replace(/<!--[\s\S]*?-->/g, "").replace(/<script\b[\s\S]*?<\/script\s*>/gi, "");
  const meta = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property ?? a.name ?? a.itemprop ?? "").toLowerCase();
    if (key && a.content !== undefined && !meta.has(key)) meta.set(key, a.content);
  }
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(head)?.[1];
  const title = tidy(meta.get("og:title") ?? meta.get("twitter:title") ?? titleTag ?? meta.get("title"), MAX_TITLE);
  if (!title) return null;
  const description = tidy(meta.get("og:description") ?? meta.get("twitter:description") ?? meta.get("description"), MAX_DESCRIPTION);
  const siteName = tidy(meta.get("og:site_name") ?? meta.get("application-name"), 60);
  const image = imageUrl(meta.get("og:image:secure_url") ?? meta.get("og:image") ?? meta.get("og:image:url") ?? meta.get("twitter:image") ?? meta.get("twitter:image:src"), pageUrl);
  return { title, ...(description && description !== title && { description }), ...(image && { image }), ...(siteName && { siteName }) };
}

/** A picture people's phones may load: absolute, https, a sensible length. */
function imageUrl(raw: string | undefined, pageUrl: string): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(decodeEntities(raw.trim()), pageUrl);
    if (u.protocol === "http:") u.protocol = "https:";
    if (u.protocol !== "https:" || u.username || u.password || u.href.length > 1000) return undefined;
    return u.href;
  } catch {
    return undefined;
  }
}
