/**
 * Port: gets a web page's HTML for a link preview card. The adapter decides how (safe-http-page-fetcher.adapter.ts
 * in production; a fake in tests). It must never reach a private address, and answers null rather than
 * throwing when the page can't be had: a missing preview is never an error for the person posting.
 */
export const LINK_PAGE_FETCHER = Symbol("LINK_PAGE_FETCHER");

export interface FetchedPage {
  /** Where the page actually was, after redirects: relative pictures are resolved against it. */
  url: string;
  /** The start of the page, decoded to text (enough for its `<head>`). */
  html: string;
}

export interface LinkPageFetcher {
  fetchPage(url: string): Promise<FetchedPage | null>;
}
