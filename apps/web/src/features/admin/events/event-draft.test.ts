import { describe, expect, it } from "vitest";
import { EMPTY_EVENT, eventProblem, toComposeInput, type EventDraft } from "./event-draft";

const NOW = Date.parse("2026-12-30T09:00:00Z"); // 10:00 in Lagos
const draft = (over: Partial<EventDraft> = {}): EventDraft => ({ ...EMPTY_EVENT, name: "Estate clean-up", starts: "2027-01-09T08:00", place: "Main gate", ...over });

describe("eventProblem", () => {
  it("accepts a complete event", () => expect(eventProblem(draft(), NOW)).toBeNull());
  it.each<[Partial<EventDraft>, RegExp]>([
    [{ name: " " }, /name/],
    [{ starts: "" }, /when it starts/],
    [{ starts: "2026-12-30T08:59" }, /already passed/],
    [{ starts: "2028-02-01T08:00" }, /year ahead/],
    [{ place: "" }, /where/],
    [{ postAt: "2026-12-30T09:30" }, /posting time has already passed/],
    [{ postAt: "2027-01-09T08:00" }, /before the event starts/],
  ])("refuses %o", (over, message) => expect(eventProblem(draft(over), NOW)).toMatch(message));
});

describe("toComposeInput", () => {
  it("puts the name on its own line and reads times as Lagos time", () => {
    expect(toComposeInput(draft({ details: " Bring gloves. ", postAt: "2027-01-02T07:00", pinDays: 3, mediaUrls: ["https://x.test/a.jpg"] }), { allHoods: true })).toEqual({
      allHoods: true,
      category: "event",
      message: "Estate clean-up\n\nBring gloves.",
      eventDate: "2027-01-09T07:00:00.000Z",
      eventLocation: "Main gate",
      mediaUrls: ["https://x.test/a.jpg"],
      pinDays: 3,
      runAt: "2027-01-02T06:00:00.000Z",
    });
  });
  it("posts now, with no photos or pin, when those are left empty", () => {
    expect(toComposeInput(draft(), { hoodIds: ["h1"] })).toMatchObject({ hoodIds: ["h1"], runAt: undefined, mediaUrls: undefined, pinDays: undefined });
  });
});
