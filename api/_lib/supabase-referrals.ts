import type { ReferralStore } from "./referrals.js";

type Config = { url: string; key: string };

function config(): Config {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY");
  return { url: url.replace(/\/$/, ""), key };
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const { url, key } = config();
  return fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...init.headers
    },
    signal: AbortSignal.timeout(4000)
  });
}

export const supabaseReferralStore: ReferralStore = {
  async findActive(code) {
    const params = new URLSearchParams({
      select: "id,code",
      code: `eq.${code}`,
      is_active: "eq.true",
      limit: "1"
    });
    const response = await request(`referral_links?${params}`);
    if (!response.ok) throw new Error(`Supabase lookup returned ${response.status}`);
    const rows = (await response.json()) as Array<{ id: string; code: string }>;
    return rows[0] ?? null;
  },

  async recordClick(referralLinkId, eventKey) {
    const response = await request("referral_clicks", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        referral_link_id: referralLinkId,
        event_key: eventKey,
        source: "website"
      })
    });
    if (!response.ok) throw new Error(`Supabase insert returned ${response.status}`);
  }
};
