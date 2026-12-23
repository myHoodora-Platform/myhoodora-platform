import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, NotFoundException, Param, Post } from "@nestjs/common";
import { InjectModel, Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { ApiBearerAuth, ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsMongoId, IsOptional, IsString, Length, Max, Min, ValidateNested } from "class-validator";
import { Model, Types } from "mongoose";
import { AuditService } from "../audit/audit.service";
import { Can } from "../shared/authz/can.decorator";
import { CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { ApiStandardErrors } from "../shared/http/api-docs";
import { ANALYTICS_EVENTS, type AnalyticsEventName } from "./domain/events";

/**
 * The team's board in Admin → Analytics (§59): charts saved from Trends, Funnels and Retention with their
 * settings, shown together. The board keeps settings only; each chart is worked out fresh when shown.
 */
export type ChartKind = "trend" | "funnel" | "retention";
export interface ChartParams {
  event?: AnalyticsEventName;
  breakdown?: "none" | "platform" | "hood" | "appVersion" | "category";
  steps?: AnalyticsEventName[];
  within?: number;
  weeks?: number;
  days?: number;
  everyone?: boolean;
  cohort?: string;
}

@Schema({ collection: "analytics_charts", versionKey: false, timestamps: true })
export class AnalyticsChart {
  @Prop({ required: true, trim: true, maxlength: 80 }) title!: string;
  @Prop({ required: true, enum: ["trend", "funnel", "retention"] }) kind!: ChartKind;
  @Prop({ type: Object, required: true }) params!: ChartParams;
  @Prop({ required: true }) order!: number;
  @Prop({ required: true }) createdBy!: string;
  @Prop() createdByName?: string;
}
export const AnalyticsChartSchema = SchemaFactory.createForClass(AnalyticsChart);
AnalyticsChartSchema.index({ order: 1 });

const MAX_CHARTS = 40;

@Injectable()
export class ChartsService {
  constructor(
    @InjectModel(AnalyticsChart.name) private readonly charts: Model<AnalyticsChart>,
    private readonly audit: AuditService,
  ) {}

  private view(r: AnalyticsChart & { _id: Types.ObjectId }) {
    return { id: String(r._id), title: r.title, kind: r.kind, params: r.params, createdByName: r.createdByName ?? "Staff" };
  }

  async list() {
    return (await this.charts.find().sort({ order: 1 }).lean<(AnalyticsChart & { _id: Types.ObjectId })[]>().exec()).map((r) => this.view(r));
  }

  async create(actor: Viewer, input: { title: string; kind: ChartKind; params: ChartParams }) {
    const count = await this.charts.countDocuments().exec();
    if (count >= MAX_CHARTS) throw new BadRequestException(`The board holds ${MAX_CHARTS} charts. Remove one first.`);
    const last = await this.charts.findOne().sort({ order: -1 }).lean().exec();
    const doc = await this.charts.create({ ...input, order: (last?.order ?? 0) + 1, createdBy: actor.uid, createdByName: actor.displayName ?? "Staff" });
    await this.audit.record(actor, "analytics_chart_saved", { type: "chart", id: String(doc._id), label: input.title });
    return this.view(doc.toObject() as AnalyticsChart & { _id: Types.ObjectId });
  }

  async remove(actor: Viewer, id: string) {
    const doc = Types.ObjectId.isValid(id) ? await this.charts.findByIdAndDelete(id).lean().exec() : null;
    if (!doc) throw new NotFoundException("No such chart.");
    await this.audit.record(actor, "analytics_chart_removed", { type: "chart", id, label: doc.title });
  }

  /** Swap with the chart before or after it. */
  async move(id: string, direction: "up" | "down") {
    const doc = Types.ObjectId.isValid(id) ? await this.charts.findById(id).exec() : null;
    if (!doc) throw new NotFoundException("No such chart.");
    const other = await this.charts
      .findOne(direction === "up" ? { order: { $lt: doc.order } } : { order: { $gt: doc.order } })
      .sort({ order: direction === "up" ? -1 : 1 })
      .exec();
    if (other) {
      const o = other.order;
      other.order = doc.order;
      doc.order = o;
      await Promise.all([doc.save(), other.save()]);
    }
    return this.list();
  }
}

class ChartParamsDto implements ChartParams {
  @IsOptional() @IsIn(ANALYTICS_EVENTS) event?: AnalyticsEventName;
  @IsOptional() @IsIn(["none", "platform", "hood", "appVersion", "category"]) breakdown?: ChartParams["breakdown"];
  @IsOptional() @IsArray() @ArrayMinSize(2) @ArrayMaxSize(6) @IsIn(ANALYTICS_EVENTS, { each: true }) steps?: AnalyticsEventName[];
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(90) within?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2) @Max(26) weeks?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(395) days?: number;
  @IsOptional() everyone?: boolean;
  @IsOptional() @IsMongoId() cohort?: string;
}
class SaveChartDto {
  @IsString() @Length(2, 80) title!: string;
  @IsIn(["trend", "funnel", "retention"]) kind!: ChartKind;
  @ValidateNested() @Type(() => ChartParamsDto) params!: ChartParamsDto;
}
class MoveDto {
  @IsIn(["up", "down"]) direction!: "up" | "down";
}

@ApiTags("admin")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Can("admin.access")
@Controller("admin/analytics/charts")
export class ChartsController {
  constructor(private readonly charts: ChartsService) {}

  @Get()
  @ApiOperation({ summary: "The team's board: saved charts in order" })
  list() {
    return this.charts.list();
  }

  @Post()
  @ApiOperation({ summary: "Save a chart to the board with its settings (audited)" })
  create(@CurrentViewer() viewer: Viewer, @Body() body: SaveChartDto) {
    return this.charts.create(viewer, { title: body.title.trim(), kind: body.kind, params: body.params });
  }

  @Post(":id/move")
  @HttpCode(200)
  @ApiOperation({ summary: "Move a chart up or down the board" })
  move(@Param("id") id: string, @Body() body: MoveDto) {
    return this.charts.move(id, body.direction);
  }

  @Delete(":id")
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiOperation({ summary: "Take a chart off the board (audited)" })
  remove(@CurrentViewer() viewer: Viewer, @Param("id") id: string) {
    return this.charts.remove(viewer, id);
  }
}
