import "server-only";
import { createClient } from "@supabase/supabase-js";

/** The sign-in service's own administration (create, reset, block, remove logins). It uses the secret service key, so it is only
 *  ever called after the database has confirmed that the person asking is the owner or an administrator. */
export function authAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).auth.admin;
}
