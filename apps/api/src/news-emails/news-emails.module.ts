import { Body, Controller, Get, HttpCode, HttpStatus, Module, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsBoolean, IsIn, IsOptional, IsString, Matches } from "class-validator";
import { Public } from "../shared/auth/public.decorator";
import { AllowSuspended, CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { ApiNotFound, ApiStandardErrors } from "../shared/http/api-docs";
import { EMAIL_LISTS, type EmailList, NewsEmailsService } from "./news-emails.service";

const TOKEN = /^[A-Za-z0-9_-]{4,64}$/;

class NewsEmailsDto {
  @IsBoolean() on!: boolean;
  @IsOptional() @IsIn(["settings", "ask_card"]) via?: "settings" | "ask_card";
}

class TokenQuery {
  @IsString() @Matches(TOKEN) t!: string;
  /** Which emails the link is about: news (default) or the neighbourhood digest. */
  @IsOptional() @IsIn(EMAIL_LISTS) list?: EmailList;
}

class ByTokenDto {
  @IsString() @Matches(TOKEN) token!: string;
  /** False (default): unsubscribe. True: "I changed my mind" on the same page. */
  @IsOptional() @IsBoolean() on?: boolean;
  /** Pressed the mail app's own Unsubscribe button, or ours on the page. */
  @IsOptional() @IsIn(["unsubscribe_link", "unsubscribe_page"]) via?: "unsubscribe_link" | "unsubscribe_page";
  @IsOptional() @IsIn(EMAIL_LISTS) list?: EmailList;
  /** Digest only: the frequency to go back to on "Undo". */
  @IsOptional() @IsIn(["daily", "weekly"]) frequency?: "daily" | "weekly";
}

/** News and greetings by email: off until someone says yes (contract §52). */
@ApiTags("news-emails")
@ApiStandardErrors()
@Controller("news-emails")
export class NewsEmailsController {
  constructor(private readonly news: NewsEmailsService) {}

  @Get("me")
  @ApiBearerAuth("firebase-jwt")
  @ApiOperation({ summary: "Whether you get news by email, and whether you've ever been asked" })
  me(@CurrentViewer() viewer: Viewer) {
    return this.news.view(viewer.uid);
  }

  @Put("me")
  @AllowSuspended()
  @ApiBearerAuth("firebase-jwt")
  @ApiOperation({ summary: "Turn news by email on or off (409: confirm your email first)" })
  set(@CurrentViewer() viewer: Viewer, @Body() body: NewsEmailsDto) {
    return this.news.set(viewer.uid, body.on, body.via ?? "settings");
  }

  @Public()
  @Get("link")
  @Throttle({ medium: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: "What an email's unsubscribe link is for: { list, on, email (masked), frequency? }. `list`: news (default) or digest. Changes nothing: mail scanners open links" })
  @ApiNotFound("Link")
  link(@Query() q: TokenQuery) {
    return this.news.byToken(q.t, q.list);
  }

  @Public()
  @Post("link")
  @Throttle({ medium: { limit: 60, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Unsubscribe (or come back) with an email's link, signed out" })
  @ApiNotFound("Link")
  setByLink(@Body() body: ByTokenDto) {
    return this.news.setByToken(body.token, body.on ?? false, body.via ?? "unsubscribe_page", body.list, body.frequency);
  }
}

@Module({ controllers: [NewsEmailsController], providers: [NewsEmailsService], exports: [NewsEmailsService] })
export class NewsEmailsModule {}
