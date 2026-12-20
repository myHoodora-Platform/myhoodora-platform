import { Logger } from "@nestjs/common";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpRequest, type IncomingMessage, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { Readable } from "node:stream";
import { isPublicAddress } from "./domain/public-address";
import type { FetchedPage, LinkPageFetcher } from "./link-page-fetcher.port";

export interface SafeFetchOptions {
  /** Whole fetch, redirects included. */
  timeoutMs?: number;
  /** Most bytes read, after decompression. Most pages' heads end in the first few KB, but some put megabytes of script first (YouTube's tags start ~800 KB in). */
  maxBytes?: number;
  maxRedirects?: number;
  /** Tests only: let a local test server through. Production always uses isPublicAddress and https. */
  allowAddress?: (ip: string) => boolean;
  allowHttp?: boolean;
}

const HTML = /^(text\/html|application\/xhtml\+xml)\b/i;

/** Refused on purpose (not a network failure), for the log. */
class Refused extends Error {}

/**
 * Fetches a page the way a careful crawler does, because the address comes from anyone's post (SSRF):
 * - https only, on the standard port; an http link is tried as https;
 * - the name is resolved here and every address checked (isPublicAddress) at connect time, so a name
 *   pointing at this machine, the private network or the cloud metadata service is refused, and so is one
 *   that changes between the check and the connection (DNS rebinding);
 * - each redirect is checked again, at most 4;
 * - no cookies, no credentials, a short timeout and a size cap (after decompression, so a zip bomb stops early);
 * - only HTML is read.
 */
export class SafeHttpPageFetcher implements LinkPageFetcher {
  private readonly logger = new Logger(SafeHttpPageFetcher.name);
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
  private readonly maxRedirects: number;
  private readonly allowAddress: (ip: string) => boolean;
  private readonly allowHttp: boolean;

  constructor(opts: SafeFetchOptions = {}) {
    this.timeoutMs = opts.timeoutMs ?? 5_000;
    this.maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
    this.maxRedirects = opts.maxRedirects ?? 4;
    this.allowAddress = opts.allowAddress ?? isPublicAddress;
    this.allowHttp = opts.allowHttp ?? false;
  }

  async fetchPage(url: string): Promise<FetchedPage | null> {
    const deadline = Date.now() + this.timeoutMs;
    let next: URL;
    try {
      next = this.checked(new URL(url));
    } catch (err) {
      this.logger.debug(`Not fetched (${(err as Error).message}): ${url}`);
      return null;
    }
    for (let hop = 0; hop <= this.maxRedirects; hop++) {
      try {
        const res = await this.get(next, deadline);
        if (res.status >= 300 && res.status < 400) {
          if (!res.location) return null;
          next = this.checked(new URL(res.location, next));
          continue;
        }
        if (res.status !== 200 || res.html === null) return null;
        return { url: next.href, html: res.html };
      } catch (err) {
        if (err instanceof Refused) this.logger.warn(`Link preview refused (${err.message}): ${next.host}`);
        else this.logger.debug(`Link preview failed (${(err as Error).message}): ${next.host}`);
        return null;
      }
    }
    return null;
  }

  /** The address as it will be fetched: https on the standard port, or refused. */
  private checked(u: URL): URL {
    const out = new URL(u.href);
    out.hash = "";
    if (out.protocol === "http:" && !this.allowHttp) {
      out.protocol = "https:";
      if (out.port === "80") out.port = "";
    }
    if (out.protocol !== "https:" && !(this.allowHttp && out.protocol === "http:")) throw new Refused(`scheme ${out.protocol}`);
    if (out.username || out.password) throw new Refused("credentials in the address");
    if (out.port && !this.allowHttp) throw new Refused(`port ${out.port}`);
    return out;
  }

  /** Resolves the name, and refuses the connection unless every address is allowed. */
  private readonly lookup: LookupFunction = (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
      if (err) return callback(err, "", 4);
      const list = addresses as unknown as LookupAddress[];
      const bad = list.find((a) => !this.allowAddress(a.address));
      if (!list.length || bad) return callback(new Refused(`${hostname} resolves to a private address`), "", 4);
      if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
      callback(null, list[0]!.address, list[0]!.family);
    });
  };

  private get(u: URL, deadline: number): Promise<{ status: number; location?: string; html: string | null }> {
    const left = deadline - Date.now();
    if (left <= 0) return Promise.reject(new Error("timed out"));
    // A literal IP never goes through lookup: check it here.
    const literal = u.hostname.replace(/^\[|\]$/g, "");
    if (/^[\d.]+$|:/.test(literal) && !this.allowAddress(literal)) return Promise.reject(new Refused(`private address ${literal}`));
    return new Promise((resolve, reject) => {
      const opts: RequestOptions = {
        method: "GET",
        lookup: this.lookup,
        timeout: left,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; myHoodoraLinkPreview/1.0)",
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
          "accept-language": "en-NG,en;q=0.9",
          "accept-encoding": "gzip, deflate, br",
        },
        // Never reuse a connection: each request is checked from the start.
        agent: false,
      };
      const req = (u.protocol === "http:" ? httpRequest : httpsRequest)(u, opts, (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, location: res.headers.location, html: null });
        }
        if (status !== 200 || !HTML.test(String(res.headers["content-type"] ?? ""))) {
          res.resume();
          return resolve({ status: status === 200 ? 415 : status, html: null });
        }
        this.read(res, deadline).then((html) => resolve({ status, html }), reject);
      });
      req.on("timeout", () => req.destroy(new Error("timed out")));
      req.on("error", reject);
      req.end();
    });
  }

  private read(res: IncomingMessage, deadline: number): Promise<string> {
    const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
    let body: Readable = res;
    if (encoding === "gzip" || encoding === "x-gzip") body = res.pipe(createGunzip());
    else if (encoding === "br") body = res.pipe(createBrotliDecompress());
    else if (encoding === "deflate") body = res.pipe(createInflate());
    const charset = /charset=["']?([\w-]+)/i.exec(String(res.headers["content-type"] ?? ""))?.[1];
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      let done = false;
      const timer = setTimeout(() => finish(), Math.max(0, deadline - Date.now()));
      const finish = (err?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        res.destroy();
        if (body !== res) body.destroy();
        if (err && !size) return reject(err);
        resolve(decode(Buffer.concat(chunks), charset));
      };
      body.on("data", (c: Buffer) => {
        chunks.push(c);
        size += c.length;
        // Enough: the head has ended, or the cap is reached.
        if (size >= this.maxBytes || /<\/head\s*>/i.test(c.toString("latin1"))) finish();
      });
      body.on("end", () => finish());
      body.on("error", (e) => finish(e));
    });
  }
}

/** Bytes to text in the page's own character set (header, then `<meta charset>`), UTF-8 if unknown. */
export function decode(bytes: Buffer, headerCharset?: string): string {
  const sniffed = headerCharset ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(bytes.subarray(0, 4096).toString("latin1"))?.[1];
  try {
    return new TextDecoder(sniffed ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}
