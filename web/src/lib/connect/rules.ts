// Which functions of a connected service run straight away, and which wait for the person to say yes.
// Only plain reading of things already there runs straight away; anything that may spend credits or change something waits, and so does anything unrecognised.

const SPENDS_OR_CHANGES = new Set(["activate", "add", "abort", "approve", "archive", "assign", "bulk", "enroll", "match", "merge", "move", "stop", "buy", "call", "connect", "create", "delete", "dismiss", "enrich", "export", "lookalike", "manage", "publish", "purchase", "recommendations", "remove", "send", "set", "signals", "start", "update", "write"]);
const ONLY_READS = new Set(["get", "list", "filters", "usage", "status", "results", "docs", "details", "options", "integrations"]);

export function needsConfirmation(tool: { name: string; annotations?: { destructiveHint?: boolean } }): boolean {
  const words = tool.name.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (tool.annotations?.destructiveHint) return true;
  if (/job_(status|results|list)$/.test(tool.name)) return false; // only asks how a job already started is doing
  if (words.some((w) => SPENDS_OR_CHANGES.has(w))) return true;
  if (words.includes("run") && !words.includes("get")) return true;
  if (words.join("-") === "search-actors" || words.join("-") === "search-apify-docs") return false;
  return !words.some((w) => ONLY_READS.has(w));
}

/** The person's whole message is a yes. A yes buried in a longer message, or in something a lookup returned, does not count. */
export const isYes = (message: string) => /^\s*(confirm(ed)?|yes|yes,? (please|confirm|go ahead)|go ahead|approved?)\s*[.!]*\s*$/i.test(message);
