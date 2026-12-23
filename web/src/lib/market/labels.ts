// Words used on the Market pages. No server code here: the forms in the browser use them too.

export const STATUSES = [
  ["not_contacted", "Not contacted"],
  ["called", "Called"],
  ["meeting_fixed", "Meeting fixed"],
  ["quotation_sent", "Quotation sent"],
  ["negotiating", "Negotiating"],
  ["converted", "Converted"],
  ["not_interested", "Not interested"],
] as const;
export const statusLabel = (s: string) => STATUSES.find(([v]) => v === s)?.[1] ?? s;

export const TIERS = [["A", "A · Hot"], ["B", "B · Warm"], ["C", "C · Low"], ["D", "D · Skip"]] as const;

export const SEGMENTS: Record<string, string> = { end_user: "End user / manufacturer", trader: "Trader / reseller", unclassified: "Unclassified" };

export const RELATIONS = [
  ["customer", "Our customer"],
  ["supplier", "We buy from them"],
  ["in_books", "In Tally, no sale yet"],
  ["new", "Not in Tally"],
] as const;
export const relationLabel = (r: string) => RELATIONS.find(([v]) => v === r)?.[1] ?? r;

export const RELEVANCE: Record<string, string> = { H: "High, matches our stock", M: "Medium", L: "Low", U: "Unknown" };
