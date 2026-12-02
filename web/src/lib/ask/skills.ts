export interface BrainSkill {
  id: string;
  name: string;
  category: "Forecasting" | "Stock" | "Sales" | "Finance" | "Operations";
  summary: string;
  prompt: string;
}

export const BRAIN_SKILLS: BrainSkill[] = [
  {
    id: "stock-inr-value",
    name: "INR Value & 1.5% Interest",
    category: "Stock",
    summary: "Total stock value in INR, monthly 1.5% carrying interest, and dead stock >6m / >1y.",
    prompt: "What is the total INR value of my stock right now, including monthly 1.5% interest cost and dead stock over 6 months and 1 year?",
  },
  {
    id: "ryg-po-timing",
    name: "RYG Stock & PO Timing",
    category: "Forecasting",
    summary: "Red/Yellow/Green/Excess stock cover and which grades need a purchase order now.",
    prompt: "Show me stock levels in Red, Yellow, Green, and Excess ranges, and tell me which grades need a purchase order based on lead time and days of stock.",
  },
  {
    id: "next-quarter-forecast",
    name: "Next Quarter Forecast vs Target",
    category: "Forecasting",
    summary: "3-layer forecast (Confirmed + Likely + Expected Repeat) against Conservative/Aggressive targets.",
    prompt: "What is our next quarter sales forecast (Confirmed, Likely, Expected Repeat) compared against our targets per salesperson and company?",
  },
  {
    id: "dream-11-brief",
    name: "Dream 11 Account Brief",
    category: "Sales",
    summary: "4 Grow / 4 Win back / 3 Crack accounts with enquiry & payment signals.",
    prompt: "Show the Dream 11 accounts (4 Grow, 4 Win back, 3 Crack) and highlight which ones are ready to convert or need attention.",
  },
  {
    id: "gp-leaderboard",
    name: "Gross Profit Leaderboard",
    category: "Finance",
    summary: "Top 20 customers, grades, and salespersons ranked by Gross Profit (excl. GST).",
    prompt: "Show the top customers and grades ranked by Gross Profit (basic sales minus basic purchase, excluding GST), not just sales value.",
  },
  {
    id: "overdue-debtors",
    name: "Overdue Debtors & Slowing Payers",
    category: "Finance",
    summary: "0–30 / 30–60 / 60–90 / >90 day buckets, avg debtor days vs target, and slowing payers.",
    prompt: "Which customers are getting slower to pay, what is our receivables ageing breakdown, and how do our debtor days compare to target?",
  },
  {
    id: "scorecards-review",
    name: "Team, Partner & Ops Scorecards",
    category: "Operations",
    summary: "Forward-looking scorecards for team members, mill/sales partners, and yard operations.",
    prompt: "Give me a summary of the scorecards for our team members, sales partners/suppliers, and operations including late orders.",
  },
  {
    id: "alert-prompts",
    name: "Active Alerts & Reminder Drafts",
    category: "Operations",
    summary: "Triggered Red-stock, PO timing, overdue debtor, and late delivery alerts with AI prompts.",
    prompt: "What alerts and notification triggers are active right now, and what immediate actions should we take?",
  },
];
