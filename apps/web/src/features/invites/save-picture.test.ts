import { describe, expect, it } from "vitest";
import { attachment, savedPictureName } from "./picture-name";
import { nameFromDisposition } from "./save-picture";

const invite = { code: "QAQQC", inviter: { firstName: "Ada" }, hood: { name: "Igando", city: "Lagos" } };

describe("saved picture names", () => {
  it("say what the picture is, where, and the code", () => {
    expect(savedPictureName("invite", "qaqqc", invite)).toBe("myHoodora invite - Igando - QAQQC.jpg");
    expect(savedPictureName("invite", "QAQQC", { ...invite, hood: null })).toBe("myHoodora invite - QAQQC.jpg");
    expect(savedPictureName("badge", "QAQQC", null)).toBe("myHoodora badge - QAQQC.png");
  });

  it("keep only characters every file system accepts", () => {
    expect(savedPictureName("invite", "AB12", { ...invite, hood: { name: 'Lekki/Phase "1": <Ajah>' } })).toBe("myHoodora invite - LekkiPhase 1 Ajah - AB12.jpg");
  });

  it("round-trip through the download header, accents included", () => {
    const name = "myHoodora invite - Ọ̀wọ̀ - AB12.jpg";
    const header = attachment(name);
    expect(header).toMatch(/^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''/);
    expect(nameFromDisposition(header)).toBe(name);
    expect(nameFromDisposition('attachment; filename="plain.jpg"')).toBe("plain.jpg");
    expect(nameFromDisposition(null)).toBeNull();
  });
});
