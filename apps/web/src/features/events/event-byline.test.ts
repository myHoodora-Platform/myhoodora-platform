import { describe, expect, it } from "vitest";
import { eventByline, isHoodTeamPost } from "@/lib/api/types";

// An event the Hood Team posts is "Posted by", a neighbour's is "Hosted by".
describe("event byline", () => {
  it("a neighbour's event is hosted by them", () => {
    expect(eventByline({}, "Ada Okafor")).toBe("Hosted by Ada Okafor");
    expect(eventByline({ source: "member", author: { kind: "neighbour" } }, "Ada Okafor")).toBe("Hosted by Ada Okafor");
    expect(eventByline({ author: { kind: "organisation" } }, "Lekki Estate Association")).toBe("Hosted by Lekki Estate Association");
  });

  it("a Hood Team event is posted by the team, whichever way the post says it's the team's", () => {
    expect(eventByline({ source: "team" }, "myHoodora Hood Team")).toBe("Posted by myHoodora Hood Team");
    expect(eventByline({ author: { kind: "team" } }, "myHoodora Hood Team")).toBe("Posted by myHoodora Hood Team");
    expect(eventByline({ source: "team", author: { kind: "team" } }, "myHoodora Hood Team")).toBe("Posted by myHoodora Hood Team");
  });

  it("isHoodTeamPost matches the same posts", () => {
    expect(isHoodTeamPost({ source: "team" })).toBe(true);
    expect(isHoodTeamPost({ author: { kind: "team" } })).toBe(true);
    expect(isHoodTeamPost({ source: "member", author: { kind: "neighbour" } })).toBe(false);
    expect(isHoodTeamPost({})).toBe(false);
  });
});
