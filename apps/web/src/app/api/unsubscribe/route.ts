import { NextRequest, NextResponse } from "next/server";
import { API_BASE_URL } from "@/lib/api/config";
import { emailListOf } from "@/lib/api/news-emails";

/**
 * The address in an email's List-Unsubscribe header (RFC 8058). Gmail, Yahoo and others POST here when
 * someone presses their own Unsubscribe button: no cookies, no page, no second question. A person who
 * opens it in a browser gets the page instead.
 */
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("t") ?? "";
  if (!token) return new NextResponse(null, { status: 400 });
  try {
    const res = await fetch(`${API_BASE_URL}/news-emails/link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, on: false, via: "unsubscribe_link", list: emailListOf(request.nextUrl.searchParams.get("list")) }),
      // The API can take a while to wake up; mail providers retry, but not for long.
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });
    // Anything but a success makes the mail provider try again.
    return new NextResponse(null, { status: res.ok ? 200 : res.status === 404 || res.status === 400 ? 404 : 502 });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}

export function GET(request: NextRequest) {
  const url = new URL("/unsubscribe", request.url);
  url.search = request.nextUrl.search;
  return NextResponse.redirect(url);
}
