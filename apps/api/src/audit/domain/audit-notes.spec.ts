import { changeNote, describeChanges, readableAuditNote } from "./audit-notes";

describe("activity log notes in plain words", () => {
  it("turns an old prize note (JSON) into the new values", () => {
    const note = '{"label":"Airtime","description":"Airtime for your phone.","weight":2,"stock":20,"dailyCap":2,"enabled":true,"valueNaira":500,"minActiveDays":null}';
    expect(readableAuditNote(note)).toBe("Saved: Weight 2 · Stock 20 · Daily cap 2 · Switched on · Value ₦500 · Active days needed: no limit");
  });

  it("turns an old settings note (field names) into labels", () => {
    const note = "formats.wheel, formats.scratch, formats.box, fallbackKey, lifetimeCapNaira, dailyBudgetNaira, claimDays, retentionDays, content.rules, content.noPurchase, content.sponsorDisclaimer, content.permitRef";
    expect(readableAuditNote(note)).toBe(
      "Changed: Wheel, Scratch card, Gift box, Fallback result, Lifetime cap, Daily budget, Time to claim, Kept for, Rules, No-purchase note, Sponsor note, Permit reference",
    );
  });

  it("writes new changes with their values, long texts only as edited", () => {
    expect(describeChanges({ "formats.wheel": true, lifetimeCapNaira: 1000, dailyBudgetNaira: 2000, claimDays: 7, "content.rules": "A long text…" })).toBe(
      "Wheel on · Lifetime cap ₦1,000 · Daily budget ₦2,000 · Time to claim 7 days · Rules edited",
    );
    expect(describeChanges({ enabled: false, stock: null })).toBe("Switched off · Stock: no limit");
    expect(describeChanges({ startsAt: "2026-12-22T23:00:00.000Z" })).toBe("Starts 23 Dec 2026, 00:00");
  });

  it("records only what changed, since forms send every field", () => {
    const airtime = { label: "Airtime", description: "Airtime for your phone.", weight: 1, stock: 20, dailyCap: 2, enabled: true, valueNaira: 500, minActiveDays: null };
    expect(changeNote({ ...airtime, weight: 2 }, airtime)).toBe("Weight 2");
    expect(changeNote({ ...airtime }, airtime)).toBe("Saved, nothing changed");
    const settings = { formats: { wheel: true, scratch: true, box: false }, dailyBudgetNaira: 2000, content: { rules: "Old" } };
    expect(changeNote({ "formats.wheel": true, "formats.box": true, dailyBudgetNaira: 2000, "content.rules": "New" }, settings)).toBe("Gift box on · Rules edited");
    // A date sent as text is the same as the stored date.
    expect(changeNote({ startsAt: "2026-12-22T23:00:00.000Z" }, { startsAt: new Date("2026-12-22T23:00:00Z") })).toBe("Saved, nothing changed");
  });

  it("leaves words people typed alone, and a cut-off JSON note as it was", () => {
    expect(readableAuditNote("Spam, reported twice")).toBe("Spam, reported twice");
    expect(readableAuditNote("ok")).toBe("ok");
    expect(readableAuditNote('{"label":"Air')).toBe('{"label":"Air');
  });
});
