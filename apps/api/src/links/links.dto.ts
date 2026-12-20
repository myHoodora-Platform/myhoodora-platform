import { IsString, IsUrl, MaxLength } from "class-validator";

/** GET /links/preview */
export class LinkPreviewQuery {
  /**
   * The link, with or without https://.
   * @example https://lagosfoods.ng/menu
   */
  @IsString()
  @MaxLength(2000)
  @IsUrl({ protocols: ["http", "https"], require_protocol: false, require_tld: true }, { message: "That isn't a web address." })
  url!: string;
}
