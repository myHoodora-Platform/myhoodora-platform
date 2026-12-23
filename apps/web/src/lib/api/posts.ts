import { askForNotifications } from "../push/web-push";
import type { User } from "firebase/auth";
import { apiFetch, withRetry } from "./client";
import { isLive } from "./config";
import { alertResolutions } from "./alerts";
import { rememberAuthor } from "./users";
import { commentCount } from "./comments";
import { decodePostContent, encodePostContent, postTypeFor } from "./post-meta";
import { isRemoved } from "./mock/moderation-state";
import { latency, load, mockId, save, update } from "./mock/store";
import { seedPosts } from "./mock/seed";
import type { ApiPost, CreatePostInput, Post, PostMeta, ReactionType } from "./types";

const POSTS_KEY = "posts";
const reactionsKey = (uid: string) => `reactions:${uid}`;

function myReactions(uid: string): Record<string, ReactionType> {
  return load<Record<string, ReactionType>>(reactionsKey(uid), () => ({}));
}

/** API document → what the UI renders. */
export function hydratePost(doc: ApiPost, viewerUid: string): Post {
  // The live API sends first-class fields (contract §1); prefer them.
  if (doc.message !== undefined && doc.category) {
    rememberAuthor(doc.author);
    const meta: PostMeta = {
      category: doc.category,
      alertCategory: doc.alertCategory,
      urgent: doc.urgent || undefined,
      eventDate: doc.eventDate,
      eventLocation: doc.eventLocation,
      visibility: doc.visibility,
      thankedName: doc.thankedName,
      priceNaira: doc.priceNaira,
      poll: doc.poll,
    };
    return {
      ...doc,
      message: doc.message,
      meta,
      commentCount: doc.commentCount ?? 0,
      reactionTotal: doc.reactionTotal ?? 0,
      myReaction: doc.myReaction ?? null,
      resolvedAt: doc.resolvedAt ?? null,
    };
  }
  // Mock store / older API: fields live in the encoded content prefix.
  const { message, meta } = decodePostContent(doc.content, doc.type);
  const liked = doc.likes.includes(viewerUid);
  return {
    ...doc,
    message,
    meta,
    commentCount: commentCount(doc._id),
    reactionTotal: doc.likes.length,
    myReaction: liked ? (myReactions(viewerUid)[doc._id] ?? "like") : null,
    resolvedAt: meta.category === "alert" ? (alertResolutions()[doc._id] ?? null) : null,
  };
}

function mockPosts(): ApiPost[] {
  return load(POSTS_KEY, seedPosts);
}

function sortNewestFirst(posts: ApiPost[]): ApiPost[] {
  return [...posts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ── Feed ────────────────────────────────────────────────────────────────────

/** live: GET /posts/neighborhood/:id?limit&skip (limit ≤ 50) */
export async function listFeed(
  user: User,
  neighborhoodId: string,
  { limit = 10, skip = 0 }: { limit?: number; skip?: number } = {},
): Promise<Post[]> {
  let docs: ApiPost[];
  if (isLive("posts.list")) {
    const params = new URLSearchParams({ limit: String(limit), skip: String(skip) });
    // Reads retry once on transient failures (flaky mobile data is common).
    docs = await withRetry(() => apiFetch<ApiPost[]>(user, `/posts/neighborhood/${neighborhoodId}?${params}`));
  } else {
    await latency();
    // Moderators can remove posts from the admin; removed posts leave the feed.
    docs = sortNewestFirst(mockPosts().filter((p) => !isRemoved("post", p._id))).slice(skip, skip + limit);
  }
  return docs.map((d) => hydratePost(d, user.uid));
}

/**
 * live: GET /posts/:id (404 outside the viewer's Hood). With the key
 * flipped back to planned, pages through the feed instead (bounded).
 */
export async function getPost(
  user: User,
  neighborhoodId: string,
  postId: string,
): Promise<Post | null> {
  if (isLive("posts.get")) {
    const doc = await apiFetch<ApiPost>(user, `/posts/${postId}`);
    return hydratePost(doc, user.uid);
  }
  if (!isLive("posts.list")) {
    await latency();
    const doc = mockPosts().find((p) => p._id === postId && !isRemoved("post", p._id));
    return doc ? hydratePost(doc, user.uid) : null;
  }
  const PAGE = 50;
  for (let page = 0; page < 6; page++) {
    const batch = await listFeed(user, neighborhoodId, { limit: PAGE, skip: page * PAGE });
    const found = batch.find((p) => p._id === postId);
    if (found) return found;
    if (batch.length < PAGE) break;
  }
  return null;
}

// ── Mutations ───────────────────────────────────────────────────────────────

/** live: POST /posts  { neighborhoodId, content, type, mediaUrls, clientId } */
export async function createPost(
  user: User,
  neighborhoodId: string,
  input: CreatePostInput,
): Promise<Post> {
  const payload = {
    neighborhoodId,
    content: encodePostContent(input.message, input.meta),
    type: postTypeFor(input.meta, Boolean(input.mediaUrls?.length)),
    mediaUrls: input.mediaUrls?.length ? input.mediaUrls.slice(0, 10) : undefined,
    clientId: input.clientId,
    ...(input.meta.category === "alert" && input.location && { location: input.location }),
    ...(input.linkPreview === false && { linkPreview: false }),
  };
  if (isLive("posts.create")) {
    const doc = await apiFetch<ApiPost>(user, "/posts", { method: "POST", json: payload });
    askForNotifications("post");
    return hydratePost(doc, user.uid);
  }
  await latency();
  const now = new Date().toISOString();
  const doc: ApiPost = {
    _id: mockId("mp"),
    authorUid: user.uid,
    neighborhoodId,
    type: payload.type,
    content: payload.content,
    mediaUrls: payload.mediaUrls ?? [],
    likes: [],
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  save(POSTS_KEY, [doc, ...mockPosts()]);
  return hydratePost(doc, user.uid);
}

/** live: PATCH /posts/:id/like — toggles the viewer's like. */
async function toggleLike(user: User, postId: string): Promise<ApiPost> {
  if (isLive("posts.like")) {
    return apiFetch<ApiPost>(user, `/posts/${postId}/like`, { method: "PATCH" });
  }
  await latency(120);
  let updated: ApiPost | undefined;
  update(POSTS_KEY, seedPosts, (posts) =>
    posts.map((p) => {
      if (p._id !== postId) return p;
      const likes = p.likes.includes(user.uid)
        ? p.likes.filter((u) => u !== user.uid)
        : [...p.likes, user.uid];
      updated = { ...p, likes };
      return updated;
    }),
  );
  if (!updated) throw new Error("Post not found.");
  return updated;
}

/**
 * Set or clear the viewer's reaction.
 * live: PUT /posts/:id/reaction { type } | DELETE /posts/:id/reaction → post.
 * Mock: the like is toggled and the reaction *type* is remembered locally.
 */
export async function setReaction(
  user: User,
  post: Post,
  type: ReactionType | null,
): Promise<Post> {
  if (isLive("posts.reaction")) {
    const doc = type
      ? await apiFetch<ApiPost>(user, `/posts/${post._id}/reaction`, { method: "PUT", json: { type } })
      : await apiFetch<ApiPost>(user, `/posts/${post._id}/reaction`, { method: "DELETE" });
    return hydratePost(doc, user.uid);
  }
  const hasReacted = post.myReaction !== null;
  const needsToggle = (type === null) === hasReacted;
  const doc = needsToggle ? await toggleLike(user, post._id) : post;
  update(reactionsKey(user.uid), () => ({}), (map: Record<string, ReactionType>) => {
    const next = { ...map };
    if (type) next[post._id] = type;
    else delete next[post._id];
    return next;
  });
  return hydratePost(doc, user.uid);
}

/** live: DELETE /posts/:id (author only — enforced by the API). */
export async function deletePost(user: User, postId: string): Promise<void> {
  if (isLive("posts.delete")) {
    await apiFetch<void>(user, `/posts/${postId}`, { method: "DELETE" });
    return;
  }
  await latency();
  save(POSTS_KEY, mockPosts().filter((p) => p._id !== postId));
}
