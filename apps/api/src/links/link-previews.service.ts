import { Inject, Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { linkAllowed } from "../moderation/blocked-sites";
import { siteOf } from "./domain/find-links";
import { parsePage } from "./domain/open-graph";
import { LINK_PAGE_FETCHER, type LinkPageFetcher } from "./link-page-fetcher.port";
import { LinkPreviewCache, type LinkPreviewView } from "./link-preview.schema";

const DAY = 24 * 60 * 60 * 1000;
/** A card is kept a week; a page with none (or that failed) is tried again after an hour. */
export const KEEP_PREVIEW_MS = 7 * DAY;
export const KEEP_MISS_MS = 60 * 60 * 1000;

/** Parameters that only say where someone clicked from: two links that differ only in these are one page. */
const TRACKING = /^(utm_\w+|fbclid|gclid|igshid|mc_cid|mc_eid|si)$/i;

/** The cache key for a link: no #fragment, no tracking parameters, host in lower case. Null if it isn't http(s). */
export function linkKey(href: string): string | null {
  try {
    const u = new URL(href);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.protocol = "https:";
    return u.href;
  } catch {
    return null;
  }
}

/**
 * Preview cards for links, as Facebook and WhatsApp show them: the page's own title, picture and
 * description, fetched by the server (never the reader's phone) through the LinkPageFetcher port, and
 * cached so a link posted by a hundred people is fetched once. Blocked sites (admin list) never get one.
 */
@Injectable()
export class LinkPreviewsService {
  private readonly logger = new Logger(LinkPreviewsService.name);
  private readonly inFlight = new Map<string, Promise<LinkPreviewView | null>>();

  constructor(
    @InjectModel(LinkPreviewCache.name) private readonly cache: Model<LinkPreviewCache>,
    @Inject(LINK_PAGE_FETCHER) private readonly fetcher: LinkPageFetcher,
  ) {}

  /** The card for a link, fetching it if it isn't known yet. Null when there's none to show. */
  async preview(href: string): Promise<LinkPreviewView | null> {
    const key = linkKey(href);
    if (!key || !linkAllowed(href)) return null;
    const known = await this.known(key);
    if (known !== undefined) return known && { ...known, url: href };
    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = this.fetchAndKeep(key).finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, pending);
    }
    const found = await pending;
    return found && { ...found, url: href };
  }

  /** Only what's already known, without fetching: a card, null (it has none), or undefined (not fetched yet). */
  async cached(href: string): Promise<LinkPreviewView | null | undefined> {
    const key = linkKey(href);
    if (!key || !linkAllowed(href)) return null;
    const known = await this.known(key);
    return known ? { ...known, url: href } : known;
  }

  private async known(key: string): Promise<LinkPreviewView | null | undefined> {
    const row = await this.cache.findOne({ key, expiresAt: { $gt: new Date() } }).lean<LinkPreviewCache>().exec();
    return row ? row.preview : undefined;
  }

  private async fetchAndKeep(key: string): Promise<LinkPreviewView | null> {
    let preview: LinkPreviewView | null = null;
    try {
      const page = await this.fetcher.fetchPage(key);
      // A link that redirects to a blocked site gets no card either.
      const summary = page && linkAllowed(page.url) ? parsePage(page.html, page.url) : null;
      if (summary) preview = { url: key, site: siteOf(key), ...summary };
    } catch (err) {
      this.logger.warn(`Link preview for ${siteOf(key)} failed: ${(err as Error).message}`);
    }
    await this.cache
      .updateOne({ key }, { $set: { preview, expiresAt: new Date(Date.now() + (preview ? KEEP_PREVIEW_MS : KEEP_MISS_MS)) } }, { upsert: true })
      .exec()
      .catch((err: Error) => this.logger.warn(`Couldn't keep a link preview: ${err.message}`));
    return preview;
  }
}
