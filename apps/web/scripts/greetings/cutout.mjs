/**
 * Cuts the people out of a photo with Apple Vision (so on a Mac only), in full colour, for layers/.
 * Once: swiftc -O scripts/greetings/cut.swift -o cut
 *   node scripts/greetings/cutout.mjs ./cut photo.jpg scripts/greetings/layers/name.webp [width 1600]
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

const [, , cut, photo, out, width = "1600"] = process.argv;
const dir = mkdtempSync(join(tmpdir(), "cutout-"));
await sharp(photo).rotate().png().toFile(join(dir, "photo.png"));
execFileSync(cut, [join(dir, "photo.png"), join(dir, "cut.png")]);
const trimmed = await sharp(join(dir, "cut.png"))
  .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 4 })
  .toBuffer();
await sharp(trimmed)
  .resize({ width: Number(width), withoutEnlargement: true })
  .webp({ quality: 90 })
  .toFile(out);
