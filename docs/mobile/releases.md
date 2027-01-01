# Shipping mobile changes

_Written 1 January 2027._

There are two ways a change reaches phones:

- An **over-the-air update** (EAS Update) carries JavaScript, styles and images. It's published automatically after merging to `main`, and phones have it within a launch or two.
- A **store release** is needed when the native code changes. Raising `version` and merging does all of it: builds on EAS, sends both stores' review, and each store publishes it to everyone once approved. A PR reaches `main` only after testing on real phones, so nothing waits for a person.

## Over-the-air updates (automatic)

[`.github/workflows/mobile-update.yml`](../../.github/workflows/mobile-update.yml) runs after CI passes on a push to `main`:

1. **Did the app change?** If the merge didn't touch `apps/mobile`, `packages/` or `pnpm-lock.yaml`, it stops. Nothing is published.
2. **Is it safe?** For each platform, it takes the native fingerprint of the code, a hash of everything native: dependencies with native code, config plugins, `app.config.ts`, including `version`. It then looks for a finished `production` store build with the same fingerprint.
   - **Found:** the store build already has this native code, so an update is safe.
   - **Not found:** native code changed. It skips that platform, and the run shows a warning: "android needs a store build" or "ios needs a store build". An update there could crash phones that don't have the new native code.
3. **Publish** to the `production` channel for the platforms that passed, with the merged PR's title as the message: `eas update --channel production --environment production`.
4. **Sentry:** it uploads the update's source maps, if `SENTRY_AUTH_TOKEN` is set.

The run's summary on GitHub (Actions → Mobile OTA update) says what it published, or why it didn't.

### Set-up (once)

- **`EXPO_TOKEN`:** expo.dev → myhoodora-mvp → Settings → Access tokens → **Add robot**. Give it the **Developer** role, or **Release Manager** if the `production` channel or the production environment variables are protected (Expo's protected resources). Copy the token into GitHub → repository Settings → Secrets and variables → Actions → **New repository secret**, named `EXPO_TOKEN`. Without it the workflow fails, saying the secret is missing.
- **Optional, for readable stack traces of updates:** the secret `SENTRY_AUTH_TOKEN`, and the variables `SENTRY_ORG` and `SENTRY_PROJECT`, the same values as on EAS.

### By hand

Actions → **Mobile OTA update** → **Run workflow** publishes the current `main`, with an optional message.

- **"Skip native check"** publishes even if no store build matches. Only use it when you're sure the native code didn't change, for example when the fingerprint differs only because of a build setting.
- To undo an update, republish the previous one: expo.dev → Updates → the update group → **Republish**. You can also run `eas update:republish --group <id>`.
- From a computer instead: `cd apps/mobile && eas update --channel production --environment production --message "…"`.

## Store releases (native changes)

A change needs a store release when the OTA run warns "needs a store build". Typical causes: adding or upgrading a library with native code, a config plugin, permissions, icons or the splash screen, or the Expo SDK.

1. **In the PR with the native change:**
   - Raise `version` in `apps/mobile/app.config.ts` and `apps/mobile/package.json`, for example `1.0.2` → `1.0.3`. Updates reach only builds with the same `version` (runtime policy `appVersion`). The build number rises by itself (`autoIncrement`, `appVersionSource: remote`).
   - Write what's new in [`apps/mobile/store/release-notes.txt`](../../apps/mobile/store/release-notes.txt): the App Store's "What's New", up to 4,000 characters. Otherwise the last release's text is used again.
2. **Merge it.** After CI passes, [`.github/workflows/mobile-release.yml`](../../.github/workflows/mobile-release.yml) ("Mobile store build") sees the new version and releases it. Nothing after the merge needs you.
   - **Android:** EAS builds and submits to Google Play's **production** track, fully rolled out and sent for review (`submit.production` in `eas.json`). Google usually reviews within a day or two, then publishes it to everyone.
   - **iOS:** EAS builds and uploads it to App Store Connect. The **Send iOS to App Review** job then waits for Apple to process the build, up to 5 hours including EAS's queue. It attaches the build to the App Store version, creating or renaming the version if needed, sets "What's New", and submits it for App Review ([`apps/mobile/scripts/app-store-review.mjs`](../../apps/mobile/scripts/app-store-review.mjs)). Apple releases it by itself once approved ("Automatically release this version").
   - **No duplicates:** a version already built or building isn't built again, and a version already in review isn't submitted again. Re-running the workflow is always safe. A failed build or a step that timed out is retried by re-running it.
3. **After approval**, Admin → Settings → Platform → App updates raises **Latest** by itself once the release reaches everyone, and **Minimum** follows 30 days later (as before).
4. Later JavaScript changes go out as updates automatically again: their fingerprint matches the new builds.

**If a store rejects it:** Apple's or Google's email says why. Fix it in a PR. If the fix is JavaScript-only, the same version can be resubmitted by hand (below); otherwise raise the version again.

**What still needs a person, rarely:** store forms when what the app collects changes (Play's **Data safety**, Apple's **App Privacy**), and the reviewer demo account in `store-listing.md`. If Google refuses to send changes for review automatically (Play Console shows "Changes not sent for review"), send them from **Publishing overview**.

### Set-up (once)

- **`EXPO_TOKEN`**, as for updates (above).
- **Google Play:** Play Console → **Publishing overview** → turn **Managed publishing** off. Otherwise approved releases wait for someone to click **Publish changes**. EAS's service account already has "Release to production".
- **App Store Connect API key**, for the App Review step. App Store Connect → Users and Access → Integrations → **App Store Connect API** → Team Keys.
  - Use a key with the **App Manager** role. The existing "[Expo] EAS Submit" key `UKJ6UYKS2R` will do if you still have its `.p8` file (Apple lets you download it only once); otherwise generate a new one.
  - Add three GitHub repository secrets: `ASC_KEY_ID` (the key ID), `ASC_ISSUER_ID` (the Issuer ID above the list), and `ASC_PRIVATE_KEY` (the whole text of the `.p8` file, including the `BEGIN`/`END` lines).
  - Without them, iOS builds are still uploaded, and the job fails, saying the key is missing.

### By hand

Actions → **Mobile store build** → **Run workflow** releases the current `main`'s version. Pick **ios**, **android** or **all**. Untick **Submit** to only build, for example to test a build first. To release that build later, run `eas submit --platform all --profile production --latest` in `apps/mobile`: Android is then released. For iOS, re-run the workflow with Submit ticked once the upload is done, and it's sent to App Review.

From a computer instead: `cd apps/mobile && eas build --platform all --profile production --auto-submit`. Then for iOS, `node scripts/app-store-review.mjs`, with the same variables the workflow sets.
