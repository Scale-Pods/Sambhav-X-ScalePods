// The services that can be connected.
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
  {
    id: "apollo", name: "Apollo", url: "https://mcp.apollo.io/mcp", header: "X-Api-Key", prefix: "",
    what: "Search people and companies, fill in contact details, and work with your Apollo contacts and email sequences.",
    keyFrom: "https://docs.apollo.io/docs/create-api-key", keyHelp: "Apollo → Settings → API keys, with \"Set as master key\" on",
  },
] as const;
