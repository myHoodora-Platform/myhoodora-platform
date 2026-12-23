import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";

/**
 * A link's preview card as stored on a post and sent to the apps (contract: `LinkPreview` in
 * packages/api-contract/src/links.ts). A copy, so the card stays as it was when posted.
 */
export interface LinkPreviewView {
  /** The link as written in the post. */
  url: string;
  /** The site it's on, always shown so people see where it goes: `jumia.com.ng`. */
  site: string;
  /** What the site calls itself, when it says ("Jumia Nigeria"). */
  siteName?: string;
  title: string;
  description?: string;
  /** https only. */
  image?: string;
}

/**
 * Each page fetched once a week at most, however many people post it: a card (or null when the page had
 * none to give) and when to forget it. Mongo deletes the row at `expiresAt`.
 */
@Schema({ collection: "link_previews", timestamps: true })
export class LinkPreviewCache {
  /** The link without its #fragment and tracking parameters. */
  @Prop({ required: true, unique: true }) key!: string;
  @Prop({ type: Object, default: null }) preview!: LinkPreviewView | null;
  @Prop({ required: true }) expiresAt!: Date;
}

export const LinkPreviewCacheSchema = SchemaFactory.createForClass(LinkPreviewCache);
LinkPreviewCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
