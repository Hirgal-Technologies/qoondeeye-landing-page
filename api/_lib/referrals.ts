import type { VercelRequest, VercelResponse } from "@vercel/node";

export const PRODUCTION_ORIGIN = "https://www.qoondeeye.com";
export const PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.mohamed_99.qoondeeye";

const CODE_PATTERN = /^[a-z0-9][a-z0-9_-]{2,31}$/;
const BOT_PATTERN =
  /bot|crawler|spider|slurp|facebookexternalhit|whatsapp|telegrambot|discordbot|preview|headless|lighthouse|curl|wget/i;
const DUPLICATE_COOKIE = "qoondeeye_ref_click";
const DUPLICATE_TTL_SECONDS = 30 * 60;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 12;

type ReferralLink = { id: string; code: string };

export interface ReferralStore {
  findActive(code: string): Promise<ReferralLink | null>;
  recordClick(referralLinkId: string, eventKey: string): Promise<void>;
}

type RateEntry = { count: number; expiresAt: number };
const rateLimits = new Map<string, RateEntry>();

export function normalizeCode(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return null;
  const code = raw;
  return CODE_PATTERN.test(code) ? code : null;
}

export function isAndroid(userAgent: string): boolean {
  return /android/i.test(userAgent);
}

export function androidDestination(code: string): string {
  const referrer = new URLSearchParams({ utm_source: "qoondeeye_referral", referral_code: code });
  const url = new URL(PLAY_STORE_URL);
  url.searchParams.set("referrer", referrer.toString());
  return url.toString();
}

export function fallbackDestination(code: string): string {
  const url = new URL(PRODUCTION_ORIGIN);
  url.searchParams.set("ref", code);
  url.hash = "download";
  return url.toString();
}

export function invalidDestination(): string {
  return `${PRODUCTION_ORIGIN}/#download`;
}

function clientAddress(req: VercelRequest): string {
  const forwarded = req.headers["x-forwarded-for"];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return value?.split(",")[0]?.trim() || req.socket.remoteAddress || "unknown";
}

function isRateLimited(key: string, now = Date.now()): boolean {
  const current = rateLimits.get(key);
  if (!current || current.expiresAt <= now) {
    rateLimits.set(key, { count: 1, expiresAt: now + RATE_WINDOW_MS });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT;
}

function cookieContainsCode(req: VercelRequest, code: string): boolean {
  return req.cookies[DUPLICATE_COOKIE] === code;
}

function setTrackingCookie(res: VercelResponse, code: string): void {
  res.setHeader(
    "Set-Cookie",
    `${DUPLICATE_COOKIE}=${encodeURIComponent(code)}; Max-Age=${DUPLICATE_TTL_SECONDS}; Path=/r/; HttpOnly; Secure; SameSite=Lax`
  );
}

export function createReferralHandler(store: ReferralStore) {
  return async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");

    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("Allow", "GET, HEAD");
      res.status(405).send("Method Not Allowed");
      return;
    }

    const code = normalizeCode(req.query.code);
    if (!code) {
      res.redirect(302, invalidDestination());
      return;
    }

    let link: ReferralLink | null;
    try {
      link = await store.findActive(code);
    } catch (error) {
      console.error("Referral validation failed", error instanceof Error ? error.message : "unknown error");
      res.redirect(302, invalidDestination());
      return;
    }

    if (!link) {
      res.redirect(302, invalidDestination());
      return;
    }

    const userAgent = String(req.headers["user-agent"] || "");
    const shouldRecord =
      req.method === "GET" &&
      userAgent.length > 0 &&
      !BOT_PATTERN.test(userAgent) &&
      !cookieContainsCode(req, code) &&
      !isRateLimited(clientAddress(req));

    if (shouldRecord) {
      try {
        await store.recordClick(link.id, crypto.randomUUID());
        setTrackingCookie(res, code);
      } catch (error) {
        // Tracking must never prevent a valid visitor from reaching the app/download page.
        console.error("Referral click recording failed", error instanceof Error ? error.message : "unknown error");
      }
    }

    const destination = isAndroid(userAgent) ? androidDestination(link.code) : fallbackDestination(link.code);
    res.redirect(302, destination);
  };
}

export function resetRateLimitsForTests(): void {
  rateLimits.clear();
}
