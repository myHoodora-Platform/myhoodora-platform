import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { Conversation, ConversationSchema } from "../chat/chat.schemas";
import { CommunicationsModule } from "../communications/communications.module";
import { HoodsModule } from "../hoods/hoods.module";
import { Listing, ListingSchema } from "../listings/listing.schema";
import { NewsEmailsModule } from "../news-emails/news-emails.module";
import { Notification, NotificationSchema } from "../notifications/notification.schema";
import { PostsModule } from "../posts/posts.module";
import { AlertEmailsService } from "./alert-emails.service";
import { AwayNudgesService } from "./away-nudges.service";
import { DigestService } from "./digest.service";
import { HoodNudgesService } from "./hood-nudges.service";
import { MessageEmailsService } from "./message-emails.service";

/**
 * Emails and pushes about activity (docs/api-contract.md §58): the message email, urgent alerts by email,
 * the digest, the daily "new event" / "something free" push, and "while you were away". Other modules only record jobs for it
 * (nudge-jobs.ts); nothing imports this module.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Conversation.name, schema: ConversationSchema },
      { name: Listing.name, schema: ListingSchema },
      { name: Notification.name, schema: NotificationSchema },
    ]),
    CommunicationsModule,
    HoodsModule,
    NewsEmailsModule,
    PostsModule,
  ],
  providers: [MessageEmailsService, AlertEmailsService, HoodNudgesService, DigestService, AwayNudgesService],
})
export class NudgesModule {}
