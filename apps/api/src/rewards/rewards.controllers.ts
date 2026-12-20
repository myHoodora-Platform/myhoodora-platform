import { Body, Controller, Get, HttpCode, HttpStatus, Ip, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Response } from "express";
import { Public } from "../shared/auth/public.decorator";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { Can } from "../shared/authz/can.decorator";
import { ApiStandardErrors } from "../shared/http/api-docs";
import { ParseObjectIdPipe } from "../shared/http/pagination";
import { ClaimDecisionDto, ClaimFormDto, ClaimListQuery, FlaggedQuery, LockDto, OutcomeUpdateDto, PlayDto, PlayReviewDto, RewardSettingsDto, UnlockDto } from "./rewards.dto";
import { RewardsService } from "./rewards.service";

@ApiTags("campaigns")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Controller("campaigns")
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  @Get("rewards")
  @ApiOperation({ summary: "Today's festive surprise: can I open it, what it could be, my earlier ones" })
  view(@CurrentViewer() viewer: Viewer) {
    return this.rewards.view(viewer);
  }

  @Post("play")
  @HttpCode(HttpStatus.OK)
  @Throttle({ medium: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: "Open today's surprise. The server picks; format is only how it's shown → { play }" })
  play(@CurrentViewer() viewer: Viewer, @Body() body: PlayDto, @Ip() ip: string) {
    return this.rewards.play(viewer, body, ip);
  }

  @Post("rewards/claims/:id")
  @Throttle({ medium: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: "A winner's claim form (only while prizes are unlocked) → { claim }" })
  claim(@CurrentViewer() viewer: Viewer, @Param("id", ParseObjectIdPipe) id: string, @Body() body: ClaimFormDto) {
    return this.rewards.submitClaim(viewer, id, body);
  }
}

/** The published odds: public, and only while prizes are unlocked (404 before). */
@ApiTags("campaigns")
@Controller("campaigns")
export class PublicRewardsController {
  constructor(private readonly rewards: RewardsService) {}

  @Public()
  @Get("rewards/odds")
  @ApiOperation({ summary: "The published odds, from the weights (404 while prizes are locked)" })
  odds() {
    return this.rewards.odds();
  }
}

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("engagement.manage")
@Controller("admin/rewards")
export class AdminRewardsController {
  constructor(private readonly rewards: RewardsService) {}

  @Get()
  @ApiOperation({ summary: "Festive rewards: catalogue, settings, unlock and today's figures" })
  get() {
    return this.rewards.adminView();
  }

  @Patch("settings")
  @ApiOperation({ summary: "Formats, limits and the words shown once prizes are on (audited)" })
  settings(@CurrentViewer() viewer: Viewer, @Body() body: RewardSettingsDto) {
    return this.rewards.updateSettings(viewer, body);
  }

  @Put("outcomes/:key")
  @ApiOperation({ summary: "Change one outcome: on/off, weight, stock, daily cap, value (audited)" })
  outcome(@CurrentViewer() viewer: Viewer, @Param("key") key: string, @Body() body: OutcomeUpdateDto) {
    return this.rewards.updateOutcome(viewer, key, body);
  }

  @Post("unlock")
  @Can("rewards.unlock")
  @ApiOperation({ summary: "Owner: unlock prizes with a clearance reference, expiry and note; prizes open at once (audited)" })
  unlock(@CurrentViewer() viewer: Viewer, @Body() body: UnlockDto) {
    return this.rewards.requestUnlock(viewer, body);
  }

  @Post("lock")
  @ApiOperation({ summary: "Kill switch: lock prizes now (audited)" })
  lock(@CurrentViewer() viewer: Viewer, @Body() body: LockDto) {
    return this.rewards.lock(viewer, body);
  }

  @Get("plays")
  @ApiOperation({ summary: "Flagged plays (?review=pending|cleared|confirmed)" })
  plays(@Query() q: FlaggedQuery) {
    return this.rewards.flaggedPlays(q.review);
  }

  @Post("plays/:id/review")
  @ApiOperation({ summary: "A flagged play looked at: cleared or confirmed, with a reason (audited)" })
  review(@CurrentViewer() viewer: Viewer, @Param("id", ParseObjectIdPipe) id: string, @Body() body: PlayReviewDto) {
    return this.rewards.reviewPlay(viewer, id, body);
  }

  @Get("claims")
  @ApiOperation({ summary: "Winners: claims by status (?status&prizeType&q&page&pageSize; format=csv, audited)" })
  async claims(@CurrentViewer() viewer: Viewer, @Query() q: ClaimListQuery, @Res({ passthrough: true }) res: Response) {
    if (q.format !== "csv") return this.rewards.listClaims(q);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="festive-winners.csv"');
    return this.rewards.exportClaims(viewer, q);
  }

  @Post("claims/:id/decide")
  @ApiOperation({ summary: "Approve, reject or mark fulfilled, with a reason (audited). Nothing is paid by code." })
  decide(@CurrentViewer() viewer: Viewer, @Param("id", ParseObjectIdPipe) id: string, @Body() body: ClaimDecisionDto) {
    return this.rewards.decideClaim(viewer, id, body);
  }
}
