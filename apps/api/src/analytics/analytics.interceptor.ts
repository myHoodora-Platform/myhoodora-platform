import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import type { Observable } from "rxjs";
import { tap } from "rxjs/operators";
import type { Viewer } from "../shared/auth/viewer";
import { AnalyticsService } from "./analytics.service";
import { CONSENT_HEADER, consentOf, eventForRoute, postCategory } from "./domain/events";

interface Req {
  method: string;
  route?: { path?: string };
  viewer?: Viewer;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * Turns successful requests into analytics actions (domain/events.ts lists which), for everyone, as a record
 * of using the service. Each is tagged with the person's "Help improve myHoodora" choice from the
 * `X-Analytics: yes | no` header (missing: never asked). Screens are the yes-only part. Runs after the handler
 * answered without an error, so refused and failed attempts never count; it never changes the answer.
 */
@Injectable()
export class AnalyticsInterceptor implements NestInterceptor {
  constructor(private readonly analytics: AnalyticsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== "http") return next.handle();
    const req = context.switchToHttp().getRequest<Req>();
    const name = eventForRoute(req.method, req.route?.path);
    if (!name) return next.handle();
    // Recorded for everyone, as part of running the service, tagged with the person's choice on that browser or phone.
    const consent = consentOf(req.headers[CONSENT_HEADER]);
    return next.handle().pipe(
      tap(() => {
        const viewer = req.viewer;
        if (!viewer?.exists) return;
        try {
          const userAgent = typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined;
          this.analytics.action(viewer, name, { userAgent, consent, category: name === "post_created" ? postCategory(req.body) : undefined });
        } catch {
          // Counting must never affect the request.
        }
      }),
    );
  }
}
