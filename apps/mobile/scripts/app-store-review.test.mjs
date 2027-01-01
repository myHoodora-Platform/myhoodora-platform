// node --test apps/mobile/scripts: the App Store review script against an in-memory App Store Connect.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { AscError, client, submitForReview, token } from "./app-store-review.mjs";

/** A tiny App Store Connect: builds, versions, localizations and review submissions. */
function fakeAsc({ builds = [], versions = [], locs = [{ id: "loc1", locale: "en-GB" }], firstVersion = false, openSubmission = null }) {
  const calls = [];
  const state = { builds, versions, locs, submissions: openSubmission ? [openSubmission] : [], items: [], whatsNew: {}, attached: {} };
  let n = 0;
  async function asc(method, path, body) {
    calls.push(`${method} ${path.split("?")[0]}`);
    const [p] = path.split("?");
    if (method === "GET" && p === "/v1/builds") {
      const v = new URLSearchParams(path.split("?")[1]).get("filter[preReleaseVersion.version]");
      const list = state.builds.filter((b) => b.pre === v).sort((a, b) => b.attributes.uploadedDate.localeCompare(a.attributes.uploadedDate));
      // Processing finishes after one look.
      const out = list.slice(0, 1).map((b) => ({ ...b }));
      for (const b of list) if (b.attributes.processingState === "PROCESSING") b.attributes.processingState = "VALID";
      return { data: out };
    }
    if (method === "GET" && /^\/v1\/apps\/[\w-]+\/appStoreVersions$/.test(p)) return { data: state.versions };
    if (method === "POST" && p === "/v1/appStoreVersions") {
      const v = { id: `v${++n}`, attributes: { ...body.attributes, appStoreState: "PREPARE_FOR_SUBMISSION" } };
      state.versions.push(v);
      return { data: v };
    }
    if (method === "PATCH" && /^\/v1\/appStoreVersions\/[\w-]+$/.test(p)) {
      const v = state.versions.find((x) => x.id === body.id);
      Object.assign(v.attributes, body.attributes);
      return { data: v };
    }
    if (method === "PATCH" && p.endsWith("/relationships/build")) {
      state.attached[p.split("/")[3]] = body.id;
      return null;
    }
    if (method === "GET" && p.endsWith("/appStoreVersionLocalizations")) return { data: state.locs.map((l) => ({ id: l.id, attributes: { locale: l.locale } })) };
    if (method === "PATCH" && p.startsWith("/v1/appStoreVersionLocalizations/")) {
      if (firstVersion) throw new AscError(409, p, "whatsNew can't be edited for the first version");
      state.whatsNew[body.id] = body.attributes.whatsNew;
      return { data: {} };
    }
    if (method === "GET" && p === "/v1/reviewSubmissions") return { data: state.submissions.filter((s) => !s.submitted) };
    if (method === "POST" && p === "/v1/reviewSubmissions") {
      const s = { id: `rs${++n}`, submitted: false };
      state.submissions.push(s);
      return { data: s };
    }
    if (method === "POST" && p === "/v1/reviewSubmissionItems") {
      const key = `${body.relationships.reviewSubmission.data.id}:${body.relationships.appStoreVersion.data.id}`;
      if (state.items.includes(key)) throw new AscError(409, p, "already added");
      state.items.push(key);
      return { data: {} };
    }
    if (method === "PATCH" && p.startsWith("/v1/reviewSubmissions/")) {
      const s = state.submissions.find((x) => x.id === body.id);
      s.submitted = body.attributes.submitted;
      for (const v of state.versions) if (state.items.includes(`${s.id}:${v.id}`)) v.attributes.appStoreState = "WAITING_FOR_REVIEW";
      return { data: s };
    }
    throw new Error(`unexpected ${method} ${path}`);
  }
  return { asc, state, calls };
}

const build = (id, pre, number, uploadedDate, processingState = "VALID") => ({ id, pre, attributes: { version: number, uploadedDate, processingState } });
const quiet = { log: () => {}, sleep: async () => {}, pollMs: 0 };

test("an update: waits for processing, renames the version being prepared, attaches, sets What's New, submits", async () => {
  const f = fakeAsc({
    builds: [build("b-old", "1.0.3", "7", "2027-01-01T10:00:00Z"), build("b-new", "1.0.3", "8", "2027-01-02T10:00:00Z", "PROCESSING")],
    versions: [
      { id: "v-live", attributes: { versionString: "1.0.2", appStoreState: "READY_FOR_SALE" } },
      { id: "v-draft", attributes: { versionString: "1.0", appStoreState: "PREPARE_FOR_SUBMISSION" } },
    ],
  });
  const r = await submitForReview(f.asc, { appId: "123", version: "1.0.3", whatsNew: " Faster feed. \n", ...quiet });
  assert.deepEqual(r, { submitted: true, build: "8" });
  const v = f.state.versions.find((x) => x.id === "v-draft");
  assert.equal(v.attributes.versionString, "1.0.3");
  assert.equal(v.attributes.releaseType, "AFTER_APPROVAL");
  assert.equal(v.attributes.appStoreState, "WAITING_FOR_REVIEW");
  assert.equal(f.state.attached["v-draft"], "b-new", "the newest build, not the older one");
  assert.deepEqual(f.state.whatsNew, { loc1: "Faster feed." });
  assert.equal(f.state.versions.length, 2, "no new version when one is being prepared");
});

test("creates the version when none is being prepared", async () => {
  const f = fakeAsc({ builds: [build("b1", "1.0.3", "8", "2027-01-02T10:00:00Z")], versions: [{ id: "v-live", attributes: { versionString: "1.0.2", appVersionState: "READY_FOR_DISTRIBUTION" } }] });
  await submitForReview(f.asc, { appId: "123", version: "1.0.3", whatsNew: "Fixes", ...quiet });
  const created = f.state.versions.find((x) => x.attributes.versionString === "1.0.3");
  assert.ok(created);
  assert.equal(created.attributes.platform, "IOS");
  assert.equal(created.attributes.appStoreState, "WAITING_FOR_REVIEW");
});

test("a re-run after submitting does nothing and doesn't wait for a build", async () => {
  const f = fakeAsc({ builds: [], versions: [{ id: "v1", attributes: { versionString: "1.0.3", appStoreState: "WAITING_FOR_REVIEW" } }] });
  const r = await submitForReview(f.asc, { appId: "123", version: "1.0.3", ...quiet });
  assert.deepEqual(r, { submitted: false, state: "WAITING_FOR_REVIEW" });
  assert.ok(!f.calls.some((c) => c.includes("/v1/builds")));
});

test("a run that stopped half-way reuses the open submission and its item", async () => {
  const f = fakeAsc({
    builds: [build("b1", "1.0.3", "8", "2027-01-02T10:00:00Z")],
    versions: [{ id: "v1", attributes: { versionString: "1.0.3", appStoreState: "PREPARE_FOR_SUBMISSION" } }],
    openSubmission: { id: "rs-open", submitted: false },
  });
  f.state.items.push("rs-open:v1");
  const r = await submitForReview(f.asc, { appId: "123", version: "1.0.3", ...quiet });
  assert.equal(r.submitted, true);
  assert.equal(f.state.submissions.length, 1);
  assert.equal(f.state.submissions[0].submitted, true);
});

test("the first version: Apple refuses What's New, and it still submits", async () => {
  const f = fakeAsc({ firstVersion: true, builds: [build("b1", "1.0.0", "1", "2027-01-02T10:00:00Z")], versions: [{ id: "v1", attributes: { versionString: "1.0.0", appStoreState: "PREPARE_FOR_SUBMISSION" } }] });
  const r = await submitForReview(f.asc, { appId: "123", version: "1.0.0", whatsNew: "Hello", ...quiet });
  assert.equal(r.submitted, true);
});

test("waits for a build uploaded after MIN_UPLOADED_AT, and gives up after WAIT_MINUTES", async () => {
  const f = fakeAsc({ builds: [build("b-old", "1.0.3", "7", "2027-01-01T10:00:00Z")], versions: [{ id: "v1", attributes: { versionString: "1.0.3", appStoreState: "PREPARE_FOR_SUBMISSION" } }] });
  await assert.rejects(
    submitForReview(f.asc, { appId: "123", version: "1.0.3", minUploadedAt: "2027-01-02T00:00:00Z", waitMinutes: 0, ...quiet }),
    /No processed build of 1\.0\.3 after 0 minutes/,
  );
  assert.equal(f.state.attached.v1, undefined, "nothing attached");
  assert.equal(f.state.versions[0].attributes.releaseType, undefined, "nothing changed in App Store Connect");
});

test("a build Apple couldn't process stops the run", async () => {
  const f = fakeAsc({ builds: [build("b1", "1.0.3", "8", "2027-01-02T10:00:00Z", "INVALID")], versions: [] });
  await assert.rejects(submitForReview(f.asc, { appId: "123", version: "1.0.3", ...quiet }), /couldn't process build 1\.0\.3 \(8\): INVALID/);
});

test("the token is a valid ES256 JWT for App Store Connect", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const t = token({ keyId: "KEY123", issuerId: "iss-1", privateKey: pem, now: 1_000_000_000_000 });
  const [h, b, s] = t.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "ES256", kid: "KEY123", typ: "JWT" });
  assert.deepEqual(JSON.parse(Buffer.from(b, "base64url")), { iss: "iss-1", iat: 1_000_000_000, exp: 1_000_001_200, aud: "appstoreconnect-v1" });
  const ok = createVerify("SHA256").update(`${h}.${b}`).verify({ key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"));
  assert.ok(ok);
});

test("the client sends the token and the body, and turns Apple's errors into AscError", async () => {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    if (url.endsWith("/bad")) return new Response(JSON.stringify({ errors: [{ title: "Conflict", detail: "nope" }] }), { status: 409 });
    if (url.endsWith("/empty")) return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  const asc = client({ keyId: "K", issuerId: "I", privateKey: pem, fetchImpl, base: "https://asc.test" });
  assert.deepEqual(await asc("GET", "/v1/x"), { data: [] });
  assert.equal(await asc("PATCH", "/v1/empty", { type: "t" }), null);
  assert.equal(seen[1].init.body, JSON.stringify({ data: { type: "t" } }));
  assert.match(seen[0].init.headers.Authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  await assert.rejects(asc("GET", "/v1/bad"), (e) => e instanceof AscError && e.status === 409 && /Conflict: nope/.test(e.message));
});
