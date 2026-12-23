import { Body, Controller, Delete, Get, HttpCode, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsMongoId, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from "class-validator";
import { Can } from "../shared/authz/can.decorator";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { ApiStandardErrors } from "../shared/http/api-docs";
import { CohortsService, type CohortRules } from "./cohorts.service";
import { ANALYTICS_EVENTS, type AnalyticsEventName } from "./domain/events";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

class DidRule {
  @IsIn(ANALYTICS_EVENTS) event!: AnalyticsEventName;
  @Type(() => Number) @IsInt() @Min(1) @Max(395) days!: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) min?: number;
}
class DidNotRule {
  @IsIn(ANALYTICS_EVENTS) event!: AnalyticsEventName;
  @Type(() => Number) @IsInt() @Min(1) @Max(395) days!: number;
}
class RulesDto implements CohortRules {
  @IsOptional() @Matches(DAY) joinedFrom?: string;
  @IsOptional() @Matches(DAY) joinedTo?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsMongoId({ each: true }) hoodIds?: string[];
  @IsOptional() @IsBoolean() verified?: boolean;
  @IsOptional() @IsArray() @IsIn(["web", "android", "ios"], { each: true }) platforms?: ("web" | "android" | "ios")[];
  @IsOptional() @ValidateNested() @Type(() => DidRule) did?: DidRule;
  @IsOptional() @ValidateNested() @Type(() => DidNotRule) didNot?: DidNotRule;
  @IsOptional() @IsIn(["granted", "denied"]) answer?: "granted" | "denied";
}
class CreateCohortDto {
  @IsString() @Length(2, 60) name!: string;
  @ValidateNested() @Type(() => RulesDto) rules!: RulesDto;
}
class PreviewDto {
  @ValidateNested() @Type(() => RulesDto) rules!: RulesDto;
}

/** Admin → Analytics → Groups (§59): saved groups of people by traits, to narrow any figure. */
@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("admin.access")
@Controller("admin/analytics/cohorts")
export class CohortsController {
  constructor(private readonly cohorts: CohortsService) {}

  @Get()
  @ApiOperation({ summary: "Saved groups, newest first" })
  list() {
    return this.cohorts.list();
  }

  @Get("hoods")
  @ApiOperation({ summary: "Open Hoods to choose from, by name" })
  hoods() {
    return this.cohorts.hoods();
  }

  @Post("preview")
  @HttpCode(200)
  @ApiOperation({ summary: "How many people these rules match now" })
  preview(@Body() body: PreviewDto) {
    return this.cohorts.preview(body.rules);
  }

  @Post()
  @ApiOperation({ summary: "Save a group (audited)" })
  create(@CurrentViewer() viewer: Viewer, @Body() body: CreateCohortDto) {
    return this.cohorts.create(viewer, body.name.trim(), body.rules);
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiOperation({ summary: "Delete a group (audited); saved charts using it fall back to everyone" })
  remove(@CurrentViewer() viewer: Viewer, @Param("id") id: string) {
    return this.cohorts.remove(viewer, id);
  }
}
