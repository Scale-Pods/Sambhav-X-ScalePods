// The services offered with one click. Any other MCP server can be added by its address.
export const PRESETS = [
  {
    id: "apify", name: "Apify", url: "https://mcp.apify.com/", header: "Authorization", prefix: "Bearer ",
    what: "Collect public data from websites: Google Maps businesses, Google search, LinkedIn, marketplaces and thousands of ready-made scrapers.",
    keyFrom: "https://console.apify.com/settings/integrations", keyHelp: "Apify Console → Settings → API & Integrations",
  },
  {
    id: "lusha", name: "Lusha", url: "https://mcp.lusha.com", header: "x-api-key", prefix: "",
    what: "Find companies and the people to talk to there, with their business email and phone number.",
    keyFrom: "https://docs.lusha.com/mcp/setup", keyHelp: "Lusha → API → Manage API Keys",
  },
] as const;
