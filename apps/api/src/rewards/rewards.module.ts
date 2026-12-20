import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { AuditModule } from "../audit/audit.module";
import { EngagementModule } from "../engagement/engagement.module";
import { FunnelModule } from "../funnel/funnel.module";
import { InvitesModule } from "../invites/invites.module";
import { User, UserSchema } from "../users/schemas/user.schema";
import { AdminRewardsController, PublicRewardsController, RewardsController } from "./rewards.controllers";
import { RewardClaim, RewardClaimSchema, RewardOutcome, RewardOutcomeSchema, RewardPlay, RewardPlaySchema, RewardSettings, RewardSettingsSchema } from "./rewards.schemas";
import { RewardsService } from "./rewards.service";

/** The festive reward reveal (contract §57). Temporary like the campaign: remove this folder and its line in app.module.ts. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: RewardOutcome.name, schema: RewardOutcomeSchema },
      { name: RewardPlay.name, schema: RewardPlaySchema },
      { name: RewardClaim.name, schema: RewardClaimSchema },
      { name: RewardSettings.name, schema: RewardSettingsSchema },
      { name: User.name, schema: UserSchema },
    ]),
    AuditModule,
    EngagementModule,
    FunnelModule,
    InvitesModule,
  ],
  controllers: [RewardsController, PublicRewardsController, AdminRewardsController],
  providers: [RewardsService],
  exports: [RewardsService],
})
export class RewardsModule {}
