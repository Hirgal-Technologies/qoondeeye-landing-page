import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  PLAY_STORE_URL,
  createReferralHandler,
  resetRateLimitsForTests,
  type ReferralStore
} from "../api/_lib/referrals.js";

function request(code: string, userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"): VercelRequest {
  return {
    method: "GET",
    query: { code },
    headers: { "user-agent": userAgent, "x-forwarded-for": "203.0.113.10" },
    cookies: {},
    socket: { remoteAddress: "203.0.113.10" }
  } as unknown as VercelRequest;
}

function response() {
  const headers = new Map<string, string | number | readonly string[]>();
  const res = {
    setHeader: vi.fn((name: string, value: string | number | readonly string[]) => {
      headers.set(name, value);
      return res;
    }),
    status: vi.fn(() => res),
    send: vi.fn(() => res),
    redirect: vi.fn(() => res)
  } as unknown as VercelResponse;
  return { res, headers };
}

function store(overrides: Partial<ReferralStore> = {}): ReferralStore {
  return {
    findActive: vi.fn(async (code) => ({ id: "7c7fd2e6-4141-44dc-a099-a335a897ca61", code })),
    recordClick: vi.fn(async () => undefined),
    ...overrides
  };
}

beforeEach(() => resetRateLimitsForTests());

describe("referral route", () => {
  it("records a valid website click with a server-generated UUID", async () => {
    const data = store();
    const { res, headers } = response();
    await createReferralHandler(data)(request("team_01"), res);

    expect(data.findActive).toHaveBeenCalledWith("team_01");
    expect(data.recordClick).toHaveBeenCalledOnce();
    const eventKey = vi.mocked(data.recordClick).mock.calls[0][1];
    expect(eventKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(headers.get("Set-Cookie")).toContain("HttpOnly");
    expect(res.redirect).toHaveBeenCalledWith(302, "https://www.qoondeeye.com/?ref=team_01#download");
  });

  it("sends Android visitors to the actual Play listing with Install Referrer data", async () => {
    const { res } = response();
    await createReferralHandler(store())(request("team_01", "Mozilla/5.0 (Linux; Android 15)"), res);

    const destination = vi.mocked(res.redirect).mock.calls[0][1] as string;
    const url = new URL(destination);
    expect(`${url.origin}${url.pathname}?id=${url.searchParams.get("id")}`).toBe(PLAY_STORE_URL);
    expect(new URLSearchParams(url.searchParams.get("referrer") || "").get("referral_code")).toBe("team_01");
  });

  it.each(["A", "bad code", "-starts-wrong", "a".repeat(33)])("rejects malformed code %s", async (code) => {
    const data = store();
    const { res } = response();
    await createReferralHandler(data)(request(code), res);
    expect(data.findActive).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(302, "https://www.qoondeeye.com/#download");
  });

  it.each(["disabled", "nonexistent"])("rejects a %s code", async () => {
    const data = store({ findActive: vi.fn(async () => null) });
    const { res } = response();
    await createReferralHandler(data)(request("valid-code"), res);
    expect(data.recordClick).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(302, "https://www.qoondeeye.com/#download");
  });

  it("still redirects when click recording fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const data = store({ recordClick: vi.fn(async () => { throw new Error("database unavailable"); }) });
    const { res } = response();
    await createReferralHandler(data)(request("valid-code"), res);
    expect(res.redirect).toHaveBeenCalledWith(302, "https://www.qoondeeye.com/?ref=valid-code#download");
  });

  it("does not count bots or duplicate-cookie requests", async () => {
    const data = store();
    const botReq = request("valid-code", "Googlebot/2.1");
    const duplicateReq = request("valid-code");
    duplicateReq.cookies.qoondeeye_ref_click = "valid-code";
    await createReferralHandler(data)(botReq, response().res);
    await createReferralHandler(data)(duplicateReq, response().res);
    expect(data.recordClick).not.toHaveBeenCalled();
  });
});
