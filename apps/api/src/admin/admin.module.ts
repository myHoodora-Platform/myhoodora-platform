import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { CommentsModule } from "../comments/comments.module";
import { HoodRequest, HoodRequestSchema } from "../hood-requests/hood-request.schema";
import { HoodsModule } from "../hoods/hoods.module";
import { InboundModule } from "../inbound/inbound.module";
import { ModerationModule } from "../moderation/moderation.module";
import { PostsModule } from "../posts/posts.module";
import { AdminReadService } from "./admin-read.service";
import { BusinessesModule } from "../businesses/businesses.module";
import { GroupsModule } from "../groups/groups.module";
import { NewsEmailsModule } from "../news-emails/news-emails.module";
import { ListingsModule } from "../listings/listings.module";
import { AdminCommunityController } from "./admin-community.controller";
import { AdminController } from "./admin.controllers";
import { ContentActionsService } from "./content-actions.service";
import { Broadcast, BroadcastSchema, BroadcastsService } from "./broadcasts.service";

/** Thin §13 API over the domain modules — no business rules of its own. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Broadcast.name, schema: BroadcastSchema },
      // For the overview's "waiting" count only; the requests themselves are HoodRequestsModule's.
      { name: HoodRequest.name, schema: HoodRequestSchema },
    ]),
    HoodsModule,
    PostsModule,
    CommentsModule,
    ModerationModule,
    InboundModule,
    ListingsModule,
    GroupsModule,
    BusinessesModule,
    NewsEmailsModule,
  ],
  controllers: [AdminController, AdminCommunityController],
  providers: [AdminReadService, BroadcastsService, ContentActionsService],
  // Festive greetings go out as broadcasts (greetings/greetings.module.ts).
  exports: [BroadcastsService],
})
export class AdminModule {}
