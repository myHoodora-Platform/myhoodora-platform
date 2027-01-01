# Shipping mobile changes

_Written 1 January 2027._

There are two ways a change reaches phones:

- An **over-the-air update** (EAS Update) carries JavaScript, styles and images. It's published automatically after merging to `main`, and phones have it within a launch or two.
- A **store build** is needed when the native code changes. Raising `version` and merging builds it on EAS and submits it to TestFlight and Google Play's internal track automatically. Sending it for review and releasing it stay in the stores.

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

## Store builds (native changes)

A change needs a store build when the OTA run warns "needs a store build". Typical causes: adding or upgrading a library with native code, a config plugin, permissions, icons or the splash screen, or the Expo SDK.

1. **In the PR with the native change, raise `version`** in `apps/mobile/app.config.ts`, for example `1.0.2` → `1.0.3`. Also raise it in `apps/mobile/package.json` to match.
   - Updates reach only builds with the same `version` (runtime policy `appVersion`), so old builds never get code that needs the new native parts.
   - The build number rises by itself (`autoIncrement`, `appVersionSource: remote`).
2. **Merge it.** After CI passes, [`.github/workflows/mobile-release.yml`](../../.github/workflows/mobile-release.yml) ("Mobile store build") sees the new version and starts both builds on EAS, with submission when they finish. It doesn't wait for them; follow them on expo.dev → myhoodora → Builds, and EAS emails if one fails.
   - **iOS** goes to **TestFlight** once its build finishes. Apple then needs 10 to 15 minutes of processing.
   - **Android** goes to Google Play's **internal** testing track, as a **draft** (`submit.production` in `eas.json`).
   - A version already built, or still building, isn't built again, so a re-run never makes a duplicate. A build that failed is retried by re-running the workflow.
3. **In the stores (you).** These steps stay manual on purpose. They need release notes, a check on a real phone, and sometimes a form update, and Apple and Google review every version anyway.
   - **App Store Connect:** add the build to a new version → **Submit to App Review**, then **Release** once it's approved.
   - **Play Console:** test the internal release, promote it to **Production** with a staged rollout, then **Send changes for review** and **Publish changes** once approved (Managed publishing is on).

   The checklists are in [app-store-release.md](./app-store-release.md) and [play-store-release.md](./play-store-release.md), with a worked example in play-store-release.md §5a.
4. Once the new builds are live, later JavaScript changes go out as updates automatically again: their fingerprint matches the new builds.

### By hand

Actions → **Mobile store build** → **Run workflow** builds the current `main`'s version. Pick **ios**, **android** or **all**, and untick **Submit** to build without sending it to the stores, for example to test a build first.

From a computer instead: `cd apps/mobile && eas build --platform all --profile production --auto-submit`.
