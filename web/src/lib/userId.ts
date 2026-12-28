// Staff sign in with an e-mail address or a short user ID. The sign-in service wants an address, so a user ID is kept as one on
// our own domain; no mail is ever sent to it.

const DOMAIN = "@staff.sambhavpipes-stock.in";

/** The address for what was typed, or null when it is neither an e-mail nor a usable user ID. */
export function toEmail(typed: string): string | null {
  const t = typed.trim().toLowerCase();
  if (t.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) && t.length <= 160 ? t : null;
  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(t) ? t + DOMAIN : null;
}

/** What to show for a stored address: the user ID alone when it is one. */
export const shownId = (email: string | null) => (email ? email.replace(DOMAIN, "") : "");
