import { createReferralHandler } from "../_lib/referrals.js";
import { supabaseReferralStore } from "../_lib/supabase-referrals.js";

export default createReferralHandler(supabaseReferralStore);
