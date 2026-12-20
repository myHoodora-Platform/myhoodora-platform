import type { User } from "firebase/auth";
import type { LinkPreview } from "@myhoodora/api-contract/links";
import { apiFetch } from "./client";
import { USE_MOCKS } from "./config";
import { hydratePost } from "./posts";
import type { ApiPost, Post } from "./types";

/** live: GET /links/preview?url= → the card a link will get on a post, or null (none, or a blocked site). */
export async function getLinkPreview(user: User, url: string): Promise<LinkPreview | null> {
  if (USE_MOCKS) return null;
  return (await apiFetch<{ preview: LinkPreview | null }>(user, `/links/preview?url=${encodeURIComponent(url)}`)).preview;
}

/** live: PATCH /posts/:id { linkPreview } → the author removes their post's link card (false) or brings it back. */
export async function setPostLinkPreview(user: User, postId: string, on: boolean): Promise<Post> {
  return hydratePost(await apiFetch<ApiPost>(user, `/posts/${postId}`, { method: "PATCH", json: { linkPreview: on } }), user.uid);
}
