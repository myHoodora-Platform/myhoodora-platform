import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { SafeHttpPageFetcher } from "./safe-http-page-fetcher.adapter";

/**
 * The fetcher against a real local server. Production refuses local addresses outright (the first test);
 * the rest let this one server through to check redirects, types, sizes and encodings.
 */
describe("SafeHttpPageFetcher", () => {
  let server: Server;
  let base: string;
  const HEAD = `<html><head><title>Hello</title></head><body>${"x".repeat(10)}</body></html>`;

  beforeAll(async () => {
    server = createServer((req, res) => {
      switch (req.url) {
        case "/page": res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(HEAD); break;
        case "/gzip": res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end(gzipSync(HEAD)); break;
        case "/latin1": res.writeHead(200, { "content-type": "text/html; charset=iso-8859-1" }).end(Buffer.from("<head><title>Caf\xe9</title></head>", "latin1")); break;
        case "/pdf": res.writeHead(200, { "content-type": "application/pdf" }).end("%PDF"); break;
        case "/big": res.writeHead(200, { "content-type": "text/html" }); res.write(`<head><title>${"a".repeat(2000)}`); res.end("z".repeat(200_000)); break;
        case "/hop": res.writeHead(302, { location: "/page" }).end(); break;
        case "/loop": res.writeHead(302, { location: "/loop" }).end(); break;
        case "/to-metadata": res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }).end(); break;
        case "/slow": setTimeout(() => res.writeHead(200, { "content-type": "text/html" }).end(HEAD), 2_000).unref(); break;
        default: res.writeHead(404).end();
      }
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    return new Promise((r) => server.close(r));
  });

  const local = (opts = {}) => new SafeHttpPageFetcher({ allowHttp: true, allowAddress: (ip) => ip === "127.0.0.1", ...opts });

  it("in production refuses this machine, private networks, the metadata service, odd ports and other schemes", async () => {
    const real = new SafeHttpPageFetcher({ timeoutMs: 2_000 });
    for (const url of [`${base}/page`, "https://127.0.0.1/", "https://localhost/", "https://[::1]/", "https://169.254.169.254/latest/meta-data/", "https://10.0.0.1/", "https://example.com:8443/", "ftp://example.com/", "file:///etc/passwd", "https://user:pw@example.com/"]) {
      await expect(real.fetchPage(url)).resolves.toBeNull();
    }
  });

  it("reads an HTML page, following a redirect", async () => {
    await expect(local().fetchPage(`${base}/page`)).resolves.toEqual({ url: `${base}/page`, html: HEAD });
    await expect(local().fetchPage(`${base}/hop`)).resolves.toEqual({ url: `${base}/page`, html: HEAD });
  });

  it("decompresses and decodes the page's own character set", async () => {
    expect((await local().fetchPage(`${base}/gzip`))?.html).toBe(HEAD);
    expect((await local().fetchPage(`${base}/latin1`))?.html).toContain("Café");
  });

  it("refuses a redirect into a private address, endless redirects, and anything that isn't HTML", async () => {
    await expect(local().fetchPage(`${base}/to-metadata`)).resolves.toBeNull();
    await expect(local().fetchPage(`${base}/loop`)).resolves.toBeNull();
    await expect(local().fetchPage(`${base}/pdf`)).resolves.toBeNull();
    await expect(local().fetchPage(`${base}/missing`)).resolves.toBeNull();
  });

  it("stops reading at the size cap, and gives up at the timeout", async () => {
    const big = await local({ maxBytes: 4_096 }).fetchPage(`${base}/big`);
    expect(big!.html.length).toBeLessThan(80_000);
    await expect(local({ timeoutMs: 300 }).fetchPage(`${base}/slow`)).resolves.toBeNull();
  });
});
