/* eslint-disable @next/next/no-img-element -- next/og draws plain <img> only */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import type { CampaignBanner } from "@myhoodora/api-contract/campaigns";
import { API_BASE_URL, USE_MOCKS } from "@/lib/api/config";
import { ogFonts } from "./fonts";

export const OG_SIZE = { width: 1200, height: 630 };

/** The campaign on now, asked server-side for a link's picture. Null when there's none, or no API. */
export async function campaignNow(): Promise<CampaignBanner | null> {
  if (USE_MOCKS) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/app-config`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(5_000) });
    return res.ok ? (((await res.json()) as { campaign?: CampaignBanner | null }).campaign ?? null) : null;
  } catch {
    return null;
  }
}

// Read from disk (the image renderer won't fetch from our own, or any private, address), and named one by
// one so the build can see which files these need. Photo credits: scripts/fetch-images.mjs; artwork: scripts/greetings.
const PICTURES = {
  hoodmas: () => readFile(join(process.cwd(), "public/og/hoodmas.jpg")),
  hoodmasWin: () => readFile(join(process.cwd(), "public/og/hoodmas-win.jpg")),
  wave: () => readFile(join(process.cwd(), "public/og/share-wave.jpg")),
  newYear: () => readFile(join(process.cwd(), "public/og/new-year.jpg")),
};

/**
 * The picture a shared link carries (1200×630): real neighbours, or the season's artwork, over a panel with a
 * few big words. The words sit in the middle, because some apps crop to a square. Sent as a JPEG: a photo
 * as a PNG is over 1 MB, and WhatsApp drops large ones (~300 KB).
 */
async function card(picture: keyof typeof PICTURES, pictureHeight: number, panel: { height: number; background: string }, words: React.ReactNode, qr?: string): Promise<Response> {
  const [photo, icon, fonts] = await Promise.all([PICTURES[picture](), readFile(join(process.cwd(), "public/og/app-icon.png")), ogFonts()]);
  const png = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: panel.background, fontFamily: "Outfit" }}>
        <img src={`data:image/jpeg;base64,${photo.toString("base64")}`} width={1200} height={pictureHeight} style={{ position: "absolute", top: 0, left: 0 }} alt="" />
        {/* Our mark: the app icon, which carries our name. */}
        <img src={`data:image/png;base64,${icon.toString("base64")}`} width={112} height={112} style={{ position: "absolute", top: 22, right: 24, borderRadius: 26, border: "4px solid #ffffff" }} alt="" />
        {/* An invite's own QR, so a saved or forwarded picture can be scanned straight into the link. */}
        {qr && (
          <div style={{ position: "absolute", top: 22, left: 24, display: "flex", flexDirection: "column", alignItems: "center", padding: "12px 12px 8px", background: "#ffffff", borderRadius: 22 }}>
            <img src={`data:image/svg+xml;base64,${Buffer.from(qr).toString("base64")}`} width={150} height={150} alt="" />
            <span style={{ marginTop: 6, fontSize: 20, fontWeight: 700, color: "#0b3d2e" }}>Scan to join</span>
          </div>
        )}
        <div style={{ position: "absolute", left: 0, bottom: 0, width: 1200, height: panel.height, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: panel.background, borderTop: "8px solid #f7b82d" }}>{words}</div>
      </div>
    ),
    { ...OG_SIZE, fonts },
  );
  const jpeg = await sharp(Buffer.from(await png.arrayBuffer()))
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
  return new Response(new Uint8Array(jpeg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": png.headers.get("Cache-Control") ?? "public, max-age=0, must-revalidate" } });
}

/** Hoodmas: the campaign's artwork, with one line along the foot saying who it's from. `win`: the one that says "Stand a chance to win". */
export const hoodmasCard = (line: string, win = false, qr?: string) =>
  card(win ? "hoodmasWin" : "hoodmas", 630, { height: 88, background: "#7a060d" }, <span style={{ color: "#fff4df", fontWeight: 700, fontSize: line.length > 62 ? 28 : line.length > 46 ? 34 : 42 }}>{line}</span>, qr);

/** Three friends waving, or the New Year picture, over two lines: a small one, then the one to read. */
export const photoCard = ({ small, big, code, newYear = false, qr }: { small: string; big: string; code?: string; newYear?: boolean; qr?: string }) =>
  card(
    newYear ? "newYear" : "wave",
    462,
    { height: 176, background: newYear ? "#070f45" : "#0b5a53" },
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ display: "flex", fontSize: 32, color: "#ffffff" }}>
        <span>{small}</span>
        {code && <span style={{ marginLeft: 16, color: "#f7b82d", fontWeight: 700 }}>{`Code ${code}`}</span>}
      </div>
      <span style={{ fontSize: big.length > 40 ? 44 : big.length > 28 ? 56 : 70, color: "#ffffff", fontWeight: 800, lineHeight: 1.15, marginTop: 2, whiteSpace: "nowrap" }}>{big}</span>
    </div>,
    qr,
  );
