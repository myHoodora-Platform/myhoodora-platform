#!/usr/bin/env node
/**
 * Sends an iOS build to App Review through the App Store Connect API, and releases it by itself once
 * Apple approves it. Run by .github/workflows/mobile-release.yml after EAS has uploaded the build
 * (docs/mobile/releases.md). No dependencies: Node 20+ (fetch, crypto).
 *
 * 1. Waits for the newest build of VERSION to finish processing at Apple.
 * 2. Finds the App Store version VERSION, or renames the one being prepared, or creates it.
 * 3. Attaches the build, sets "release after approval", and the "What's New" text.
 * 4. Adds the version to a review submission and submits it.
 * Re-running is safe: a version already waiting for or in review, or approved, is left alone.
 *
 * Environment:
 *   ASC_KEY_ID, ASC_ISSUER_ID, ASC_PRIVATE_KEY  App Store Connect API key (the .p8 file's text)
 *   ASC_APP_ID        Apple ID of the app (eas.json submit.production.ios.ascAppId)
 *   VERSION           e.g. 1.0.3 (app.config.ts `version`)
 *   WHATS_NEW         the "What's New" text (updates only; the first version has none)
 *   MIN_UPLOADED_AT   optional ISO time: wait for a build uploaded after it (a build just started)
 *   WAIT_MINUTES      optional, how long to wait for the build (default 300)
 */
import { Buffer } from "node:buffer";
import { createSign } from "node:crypto";

const API = "https://api.appstoreconnect.apple.com";
/** States in which the version can still be edited and submitted. */
const EDITABLE = new Set(["PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY", "READY_FOR_REVIEW"]);
/** Already on its way: nothing to do. */
const SUBMITTED = new Set(["WAITING_FOR_REVIEW", "IN_REVIEW", "PENDING_APPLE_RELEASE", "PENDING_DEVELOPER_RELEASE", "ACCEPTED", "PROCESSING_FOR_DISTRIBUTION", "READY_FOR_DISTRIBUTION", "READY_FOR_SALE"]);

const b64url = (b) => Buffer.from(b).toString("base64url");

/** An App Store Connect token: ES256, valid for 20 minutes (Apple's maximum). */
export function token({ keyId, issuerId, privateKey, now = Date.now() }) {
  const iat = Math.floor(now / 1000);
  const head = b64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: issuerId, iat, exp: iat + 20 * 60, aud: "appstoreconnect-v1" }));
  const sig = createSign("SHA256").update(`${head}.${body}`).sign({ key: privateKey, dsaEncoding: "ieee-p1363" });
  return `${head}.${body}.${b64url(sig)}`;
}

export class AscError extends Error {
  constructor(status, path, detail) {
    super(`App Store Connect ${status} on ${path}: ${detail}`);
    this.status = status;
  }
}

export function client({ keyId, issuerId, privateKey, fetchImpl = fetch, base = API }) {
  return async function asc(method, path, body) {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token({ keyId, issuerId, privateKey })}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify({ data: body }) : undefined,
    });
    if (res.status === 204) return null;
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = (json.errors ?? []).map((e) => `${e.title}: ${e.detail}`).join("; ") || res.statusText;
      throw new AscError(res.status, path, detail);
    }
    return json;
  };
}

const stateOf = (v) => v.attributes.appVersionState ?? v.attributes.appStoreState;

/** The newest build of the version once Apple has processed it. */
export async function waitForBuild(asc, { appId, version, minUploadedAt, waitMinutes = 300, pollMs = 60_000, log = console.log, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const deadline = Date.now() + waitMinutes * 60_000;
  const q = `/v1/builds?filter[app]=${appId}&filter[preReleaseVersion.version]=${encodeURIComponent(version)}&sort=-uploadedDate&limit=1`;
  for (;;) {
    const build = (await asc("GET", q)).data[0];
    const fresh = build && (!minUploadedAt || new Date(build.attributes.uploadedDate) >= new Date(minUploadedAt));
    if (fresh) {
      const s = build.attributes.processingState;
      if (s === "VALID") {
        log(`Build ${version} (${build.attributes.version}) is processed.`);
        return build;
      }
      if (s === "FAILED" || s === "INVALID") throw new Error(`Apple couldn't process build ${version} (${build.attributes.version}): ${s}.`);
      log(`Build ${version} (${build.attributes.version}) is ${s.toLowerCase()} at Apple. Waiting.`);
    } else {
      log(`No build of ${version} at App Store Connect yet (EAS is still building or uploading). Waiting.`);
    }
    if (Date.now() >= deadline) throw new Error(`No processed build of ${version} after ${waitMinutes} minutes. Check expo.dev → Builds, then re-run.`);
    await sleep(pollMs);
  }
}

/** The App Store version to submit: VERSION itself, else the one being prepared (renamed), else a new one. */
export async function versionToSubmit(asc, { appId, version, log = console.log }) {
  const all = (await asc("GET", `/v1/apps/${appId}/appStoreVersions?filter[platform]=IOS&limit=50`)).data;
  const same = all.find((v) => v.attributes.versionString === version);
  if (same) return same;
  const editable = all.find((v) => EDITABLE.has(stateOf(v)));
  if (editable) {
    log(`Renaming the App Store version being prepared, ${editable.attributes.versionString}, to ${version}.`);
    return (await asc("PATCH", `/v1/appStoreVersions/${editable.id}`, { type: "appStoreVersions", id: editable.id, attributes: { versionString: version } })).data;
  }
  log(`Creating App Store version ${version}.`);
  return (
    await asc("POST", "/v1/appStoreVersions", {
      type: "appStoreVersions",
      attributes: { platform: "IOS", versionString: version, releaseType: "AFTER_APPROVAL" },
      relationships: { app: { data: { type: "apps", id: appId } } },
    })
  ).data;
}

export async function submitForReview(asc, opts) {
  const { appId, version, whatsNew, log = console.log } = opts;
  // Already submitted or approved (a re-run): nothing to do, and no need to wait for a build.
  const all = (await asc("GET", `/v1/apps/${appId}/appStoreVersions?filter[platform]=IOS&limit=50`)).data;
  const existing = all.find((x) => x.attributes.versionString === version);
  if (existing && SUBMITTED.has(stateOf(existing))) {
    const state = stateOf(existing);
    log(`Version ${version} is already ${state.toLowerCase().replace(/_/g, " ")}. Nothing to do.`);
    return { submitted: false, state };
  }

  // The build first: nothing in App Store Connect changes until there's a processed build to submit.
  const build = await waitForBuild(asc, opts);
  const v = await versionToSubmit(asc, opts);
  const state = stateOf(v);
  if (!EDITABLE.has(state)) throw new Error(`Version ${version} is ${state}, which can't be submitted. Check App Store Connect.`);
  await asc("PATCH", `/v1/appStoreVersions/${v.id}`, { type: "appStoreVersions", id: v.id, attributes: { releaseType: "AFTER_APPROVAL" } });
  await asc("PATCH", `/v1/appStoreVersions/${v.id}/relationships/build`, { type: "builds", id: build.id });
  log(`Build ${build.attributes.version} attached to version ${version}, released by itself once approved.`);

  if (whatsNew?.trim()) {
    const locs = (await asc("GET", `/v1/appStoreVersions/${v.id}/appStoreVersionLocalizations`)).data;
    for (const l of locs) {
      try {
        await asc("PATCH", `/v1/appStoreVersionLocalizations/${l.id}`, { type: "appStoreVersionLocalizations", id: l.id, attributes: { whatsNew: whatsNew.trim() } });
        log(`"What's New" set (${l.attributes.locale}).`);
      } catch (e) {
        // The app's first version can't have "What's New": Apple refuses it, and that's fine.
        if (e instanceof AscError && e.status === 409) log(`"What's New" not set (${l.attributes.locale}): ${e.message}`);
        else throw e;
      }
    }
  }

  // One open submission per platform: use it if there is one (an earlier run that stopped half-way).
  const open = (await asc("GET", `/v1/reviewSubmissions?filter[app]=${appId}&filter[platform]=IOS&filter[state]=READY_FOR_REVIEW`)).data[0];
  const submission =
    open ??
    (await asc("POST", "/v1/reviewSubmissions", { type: "reviewSubmissions", attributes: { platform: "IOS" }, relationships: { app: { data: { type: "apps", id: appId } } } })).data;
  try {
    await asc("POST", "/v1/reviewSubmissionItems", {
      type: "reviewSubmissionItems",
      relationships: { reviewSubmission: { data: { type: "reviewSubmissions", id: submission.id } }, appStoreVersion: { data: { type: "appStoreVersions", id: v.id } } },
    });
  } catch (e) {
    // Already in this submission from an earlier run.
    if (!(e instanceof AscError && e.status === 409)) throw e;
    log("The version is already in the open review submission.");
  }
  await asc("PATCH", `/v1/reviewSubmissions/${submission.id}`, { type: "reviewSubmissions", id: submission.id, attributes: { submitted: true } });
  log(`Version ${version} submitted to App Review. Apple releases it once approved.`);
  return { submitted: true, build: build.attributes.version };
}

async function main() {
  const need = ["ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_PRIVATE_KEY", "ASC_APP_ID", "VERSION"];
  const missing = need.filter((k) => !process.env[k]?.trim());
  if (missing.length) throw new Error(`Missing ${missing.join(", ")}.`);
  const env = process.env;
  const asc = client({ keyId: env.ASC_KEY_ID.trim(), issuerId: env.ASC_ISSUER_ID.trim(), privateKey: env.ASC_PRIVATE_KEY.replace(/\\n/g, "\n") });
  await submitForReview(asc, {
    appId: env.ASC_APP_ID.trim(),
    version: env.VERSION.trim(),
    whatsNew: env.WHATS_NEW,
    minUploadedAt: env.MIN_UPLOADED_AT || undefined,
    waitMinutes: Number(env.WAIT_MINUTES) || 300,
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(`::error::${e.message}`);
    process.exit(1);
  });
}
