import { Controller, Get, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Can } from "../shared/authz/can.decorator";
import { ApiStandardErrors } from "../shared/http/api-docs";
import { Throttle } from "@nestjs/throttler";
import { LinkPreviewQuery } from "./links.dto";
import { LinkPreviewsService } from "./link-previews.service";
import type { LinkPreviewView } from "./link-preview.schema";

@ApiTags("links")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Controller("links")
export class LinksController {
  constructor(private readonly previews: LinkPreviewsService) {}

  /** For the composer: the card a link in the post will get, so the author sees it (and can remove it) before posting. */
  @Get("preview")
  @Can("content.create")
  @ApiOperation({ summary: "The preview card for a link (title, picture, site), or null when it has none → { preview }" })
  @Throttle({ medium: { limit: 30, ttl: 60_000 } })
  async preview(@Query() q: LinkPreviewQuery): Promise<{ preview: LinkPreviewView | null }> {
    const href = /^https?:\/\//i.test(q.url) ? q.url : `https://${q.url}`;
    return { preview: await this.previews.preview(href) };
  }
}
