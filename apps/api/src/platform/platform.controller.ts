import { Controller, Get } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "../shared/auth/public.decorator";
import { PlatformSettingsService } from "./platform-settings.service";
import { CampaignsService } from "../campaigns/campaigns.module";
import { SeasonsService, type SeasonView } from "../seasons/seasons.service";

/** Same shape as packages/api-contract/src/app-config.ts (the API doesn't import the contract package). */
interface AppConfig {
  analytics: { reaskDays: number };
  links: { hoodoraAiStudio: string | null };
  updates: Record<"android" | "ios", { latest: string; minimum: string; storeUrl: string | null }>;
  /** The festive season on now, or starting within a day (contract §41); null otherwise. */
  season: SeasonView | null;
  /** The festive campaign's banner while it's on (contract §53); null otherwise. */
  campaign: Awaited<ReturnType<CampaignsService["forApps"]>>;
  /** "Get the app" prompts on the mobile website (contract §43). */
  appPrompts: { banner: boolean; sheet: boolean; sheetEveryDays: number };
  /** Emails an admin has switched on (contract §58): settings offer the digest only while it's sent. */
  emails: { digest: boolean };
  /** The website's key for browser notifications (VAPID public key); null while they're off. */
  webPushKey: string | null;
}

/**
 * The admin-set rules the apps follow (docs/api-contract.md). Public: the website's /ai address asks
 * before anyone signs in, and nothing here is about a person.
 */
@ApiTags("platform")
@Controller("app-config")
export class PlatformController {
  constructor(
    private readonly settings: PlatformSettingsService,
    private readonly seasons: SeasonsService,
    private readonly campaigns: CampaignsService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @Public()
  @ApiOperation({
    summary: "App settings set by admins",
    description:
      "How many days before the app asks again someone who said no to usage analytics (0: never), and the AI Studio address when myHoodora AI links should go there (null: our own /ai page), and the latest and minimum app store versions per platform (storeUrl null: not in that store yet), and the festive season on now or starting within a day (null: none), and which optional emails are switched on (`emails.digest`), and the public key browsers subscribe to notifications with (`webPushKey`, null: off).",
  })
  async get(): Promise<AppConfig> {
    const { analyticsReaskDays, hoodoraAi, appUpdates, appPrompts, digestOn } = await this.settings.get();
    const rule = (r: (typeof appUpdates)["android"]) => ({ latest: r.latest, minimum: r.minimum, storeUrl: r.storeUrl || null });
    return {
      analytics: { reaskDays: analyticsReaskDays },
      links: { hoodoraAiStudio: hoodoraAi.target === "studio" ? hoodoraAi.studioUrl : null },
      updates: { android: rule(appUpdates.android), ios: rule(appUpdates.ios) },
      season: await this.seasons.forApps(),
      campaign: await this.campaigns.forApps(),
      appPrompts,
      emails: { digest: digestOn },
      // Only the public half; usable only with both keys set on the server.
      webPushKey: (this.config.get<string>("push.webPush.privateKey") && this.config.get<string>("push.webPush.publicKey")) || null,
    };
  }
}
