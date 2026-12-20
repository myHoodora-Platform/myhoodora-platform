import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { LINK_PAGE_FETCHER } from "./link-page-fetcher.port";
import { LinkPreviewCache, LinkPreviewCacheSchema } from "./link-preview.schema";
import { LinkPreviewsService } from "./link-previews.service";
import { LinksController } from "./links.controller";
import { SafeHttpPageFetcher } from "./safe-http-page-fetcher.adapter";

@Module({
  imports: [MongooseModule.forFeature([{ name: LinkPreviewCache.name, schema: LinkPreviewCacheSchema }])],
  controllers: [LinksController],
  providers: [LinkPreviewsService, { provide: LINK_PAGE_FETCHER, useFactory: () => new SafeHttpPageFetcher() }],
  exports: [LinkPreviewsService],
})
export class LinksModule {}
