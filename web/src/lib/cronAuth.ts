import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

/** True when the request carries "Authorization: Bearer <CRON_SECRET>", as Vercel's scheduler sends it. */
export function fromScheduler(req: NextRequest): boolean {
  const secret = Buffer.from(process.env.CRON_SECRET ?? "");
  const given = Buffer.from((req.headers.get("authorization") ?? "").replace(/^Bearer /i, ""));
  return secret.length >= 16 && given.length === secret.length && timingSafeEqual(secret, given);
}
