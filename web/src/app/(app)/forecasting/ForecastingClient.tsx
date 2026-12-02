"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Bell, CheckCircle2, Clock, Loader2, Save, Sparkles, TrendingUp } from "lucide-react";
import { Badge, Card, Stat, Th, td } from "@/components/ui";
import type { ForecastingSnapshot, SalesTargetRow, StockZone } from "@/lib/forecasting";

const ALL_SALESPERSONS = ["Harshil", "Sagar", "Mukesh", "Ronik", "Aishwariya", "Siddh", "Ronak"] as const;

const inr = (v: number) => "₹" + Math.round(v).toLocaleString("en-IN");
const inrCompact = (v: number) => {
  const abs = Math.abs(v);
  if (abs >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `₹${(v / 1e5).toFixed(2)} L`;
  return inr(v);
};

const ZONE_BADGE: Record<StockZone, { tone: "error" | "warning" | "ok" | "info"; label: string }> = {
  red: { tone: "error", label: "RED (<1m)" },
  yellow: { tone: "warning", label: "YELLOW (1–2m)" },
  green: { tone: "ok", label: "GREEN (2–6m)" },
  excess: { tone: "info", label: "EXCESS (>6m)" },
};

type TabId = "stock" | "forecast" | "customers" | "finance" | "scorecards" | "alerts";

export function ForecastingClient({ initial }: { initial: ForecastingSnapshot }) {
  const router = useRouter();
  const [snap, setSnap] = useState<ForecastingSnapshot>(initial);
  const [tab, setTab] = useState<TabId>("stock");

  // Filter bar state
  const [fyQuarter, setFyQuarter] = useState(initial.filter.fyQuarter);
  const [company, setCompany] = useState(initial.filter.company);
  const [salesperson, setSalesperson] = useState(initial.filter.salesperson ?? "");
  const [grade, setGrade] = useState(initial.filter.grade ?? "");
  const [thickness, setThickness] = useState(initial.filter.thicknessMm != null ? String(initial.filter.thicknessMm) : "");
  const [customer, setCustomer] = useState(initial.filter.customer ?? "");
  const [mode, setMode] = useState(initial.filter.targetMode);
  const [loading, setLoading] = useState(false);

  // AI Prediction workflow state
  const [predicting, setPredicting] = useState(false);
  const [prediction, setPrediction] = useState<{ analysis: string; provider: string; generatedAt: string } | null>(null);

  // Editable Targets state
  const [targets, setTargets] = useState<SalesTargetRow[]>(initial.targets);
  const [savingTarget, setSavingTarget] = useState<string | null>(null);
  const [targetMsg, setTargetMsg] = useState<string | null>(null);

  // Editable Alert rules state
  const [alertRules, setAlertRules] = useState(initial.alertRules);
  const [savingAlert, setSavingAlert] = useState<string | null>(null);

  async function applyFilters(nextMode = mode) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("q", fyQuarter);
      params.set("company", company);
      params.set("mode", nextMode);
      if (salesperson) params.set("salesperson", salesperson);
      if (grade) params.set("grade", grade);
      if (thickness) params.set("thickness", thickness);
      if (customer) params.set("customer", customer);

      const res = await fetch(`/api/forecast?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as ForecastingSnapshot;
        setSnap(next);
        setTargets(next.targets);
        setAlertRules(next.alertRules);
      }
      router.replace(`/forecasting?${params.toString()}`, { scroll: false });
    } finally {
      setLoading(false);
    }
  }

  async function runPrediction() {
    setPredicting(true);
    try {
      const res = await fetch("/api/forecast/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fyQuarter, company, mode }),
      });
      if (res.ok) {
        setPrediction(await res.json());
      }
    } finally {
      setPredicting(false);
    }
  }

  async function saveTargetRow(row: SalesTargetRow) {
    const key = `${row.company}-${row.salesperson}`;
    setSavingTarget(key);
    setTargetMsg(null);
    try {
      const res = await fetch("/api/forecast/targets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(row),
      });
      if (res.ok) {
        setTargetMsg(`Saved target for ${row.salesperson} (${row.company})`);
        await applyFilters();
      }
    } finally {
      setSavingTarget(null);
    }
  }

  async function toggleAlertRule(code: string, enabled: boolean, promptTemplate: string) {
    setSavingAlert(code);
    try {
      const res = await fetch("/api/forecast/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, enabled, promptTemplate }),
      });
      if (res.ok) {
        setAlertRules((prev) => prev.map((r) => (r.code === code ? { ...r, enabled, promptTemplate } : r)));
      }
    } finally {
      setSavingAlert(null);
    }
  }

  const tabs: { id: TabId; label: string }[] = [
    { id: "stock", label: "Stock RYG & PO Timing (P3, P10)" },
    { id: "forecast", label: "Forecast, Targets & 5-Yr (P1, P2)" },
    { id: "customers", label: "Customers, Dream 11 & Funnel (P4–P7)" },
    { id: "finance", label: "GP, Debtors, Suppliers & Delivery (P8–P12)" },
    { id: "scorecards", label: "Scorecards (Team, Partners, Ops)" },
    { id: "alerts", label: "Alerts, Prompts & Readiness" },
  ];

  return (
    <div className="space-y-6">
      {/* 6 Universal Filters + Conservative/Aggressive Mode */}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <label className="text-[0.76rem] font-semibold text-muted">
            FY Quarter (5 yrs)
            <select value={fyQuarter} onChange={(e) => setFyQuarter(e.target.value)} className="mt-1 w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.86rem] text-ink">
              {snap.quarters.map((qtr) => <option key={qtr} value={qtr}>{qtr}</option>)}
            </select>
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Company
            <select value={company} onChange={(e) => setCompany(e.target.value as "BOTH" | "SPF" | "SAI")} className="mt-1 w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.86rem] text-ink">
              <option value="BOTH">Both (SPF + Sai)</option>
              <option value="SPF">SPF only</option>
              <option value="SAI">Sai Steel only</option>
            </select>
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Salesperson
            <select value={salesperson} onChange={(e) => setSalesperson(e.target.value)} className="mt-1 w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.86rem] text-ink">
              <option value="">All key persons</option>
              {ALL_SALESPERSONS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Grade
            <input value={grade} onChange={(e) => setGrade(e.target.value)} placeholder="e.g. SA 516 Gr 70" className="mt-1 w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.86rem] text-ink" />
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Thickness (mm)
            <input value={thickness} onChange={(e) => setThickness(e.target.value)} placeholder="e.g. 16" type="number" className="mt-1 w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.86rem] text-ink" />
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Customer
            <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Any customer..." className="mt-1 w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.86rem] text-ink" />
          </label>
          <div className="flex flex-col justify-end gap-1.5">
            <div className="flex rounded-md border border-line bg-surface p-0.5 text-[0.78rem]">
              <button type="button" onClick={() => { setMode("conservative"); void applyFilters("conservative"); }} className={"flex-1 rounded py-1 font-semibold " + (mode === "conservative" ? "bg-card text-brand shadow-sm" : "text-muted")}>Conservative</button>
              <button type="button" onClick={() => { setMode("aggressive"); void applyFilters("aggressive"); }} className={"flex-1 rounded py-1 font-semibold " + (mode === "aggressive" ? "bg-card text-accent shadow-sm" : "text-muted")}>Aggressive</button>
            </div>
            <button type="button" onClick={() => void applyFilters()} disabled={loading} className="inline-flex items-center justify-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-[0.84rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-50">
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Apply Filters
            </button>
          </div>
        </div>
      </Card>

      {/* Headline Forward-Looking Stats */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Stock INR Value" value={inrCompact(snap.stockSummary.totalValueInr)} sub={`${snap.stockSummary.totalKg.toLocaleString("en-IN")} kg · 1.5% interest: ${inrCompact(snap.stockSummary.monthlyInterestInr)}/mo`} />
        <Stat label="RYG Stock Alerts" value={`${snap.stockSummary.redCount} Red`} tone="accent" sub={`${snap.stockSummary.yellowCount} Yellow · ${snap.stockSummary.greenCount} Green · ${snap.stockSummary.excessCount} Excess`} />
        <Stat label="Next Qtr Forecast" value={inrCompact(snap.nextQuarterForecast.totalForecastInr)} sub={`Target (${mode}): ${snap.nextQuarterForecast.targetInr > 0 ? inrCompact(snap.nextQuarterForecast.targetInr) : "Set below"}`} />
        <Stat label="Overdue & Debtor Days" value={`${snap.receivables.avgDebtorDays}d`} sub={`Target: ${snap.receivables.targetDebtorDays}d · Overdue: ${inrCompact(snap.receivables.overdueInr)}`} />
      </div>

      {/* AI Prediction Workflow Banner */}
      <Card title="AI Prediction Workflow (Forward-Looking)" aside={
        <button type="button" onClick={() => void runPrediction()} disabled={predicting} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-[0.82rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-50">
          {predicting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {predicting ? "Analysing..." : "Run AI Prediction"}
        </button>
      }>
        <div className="p-5 text-[0.9rem] leading-relaxed text-ink">
          {prediction ? (
            <div className="space-y-2 whitespace-pre-wrap">
              {prediction.analysis}
              <p className="pt-1 text-[0.76rem] text-muted">Generated via {prediction.provider} · {new Date(prediction.generatedAt).toLocaleTimeString()}</p>
            </div>
          ) : (
            <p className="text-muted">Click <strong>Run AI Prediction</strong> to analyse historical 5-year patterns, current RYG stock cover, lead times, open quotations, and debtor velocity into a 90-day forward action plan.</p>
          )}
        </div>
      </Card>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)}
            className={"rounded-lg px-3.5 py-2 text-[0.84rem] font-semibold transition-colors " + (tab === t.id ? "bg-brand text-white" : "bg-card text-muted hover:text-ink border border-line")}>
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Stock RYG, PO Timing & Dead Stock */}
      {tab === "stock" && (
        <div id="stock-grid" className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-[0.74rem] font-semibold uppercase tracking-wider text-muted">Dead Stock (6–12 months)</p>
              <p className="mt-1 font-display text-2xl font-bold">{snap.stockSummary.deadStock6mKg.toLocaleString("en-IN")} kg</p>
            </Card>
            <Card className="p-4">
              <p className="text-[0.74rem] font-semibold uppercase tracking-wider text-muted">Dead Stock (&gt;1 year)</p>
              <p className="mt-1 font-display text-2xl font-bold text-bad">{snap.stockSummary.deadStock1yKg.toLocaleString("en-IN")} kg</p>
            </Card>
            <Card className="p-4">
              <p className="text-[0.74rem] font-semibold uppercase tracking-wider text-muted">Dead Stock 1.5% Interest / mo</p>
              <p className="mt-1 font-display text-2xl font-bold text-accent">{inrCompact(snap.stockSummary.deadStockInterestMonthlyInr)}</p>
            </Card>
          </div>

          <Card title="Grade × Thickness RYG Cover & Purchase-Order Timing" aside={<span className="text-[0.8rem] text-muted">Projected = Today + Mill − Committed</span>}>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50">
                  <tr>
                    <Th>Grade</Th>
                    <Th right>Size (mm)</Th>
                    <Th right>Stock (kg)</Th>
                    <Th right>Value (INR)</Th>
                    <Th right>1.5% Int/mo</Th>
                    <Th right>Cover (mo)</Th>
                    <Th>Zone</Th>
                    <Th>PO Timing Action</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {snap.stockCells.map((c, idx) => {
                    const zb = ZONE_BADGE[c.zone];
                    return (
                      <tr key={`${c.grade}-${c.thicknessMm}-${idx}`} className="hover:bg-surface/40">
                        <td className={td + " font-semibold"}>{c.grade}</td>
                        <td className={td + " text-right"}>{c.thicknessMm}</td>
                        <td className={td + " text-right"}>{c.stockKg.toLocaleString("en-IN")}</td>
                        <td className={td + " text-right"}>{inrCompact(c.stockValueInr)}</td>
                        <td className={td + " text-right text-muted"}>{inr(c.monthlyInterestInr)}</td>
                        <td className={td + " text-right font-semibold"}>{c.monthsOfCover} ({c.daysOfStock}d)</td>
                        <td className={td}><Badge tone={zb.tone}>{zb.label}</Badge></td>
                        <td className={td}>
                          {c.poAction === "ORDER_NOW" && <span className="font-semibold text-bad">Order Now (~{c.recommendedOrderKg.toLocaleString("en-IN")} kg · {c.leadTimeDays}d lead)</span>}
                          {c.poAction === "ORDER_SOON" && <span className="font-semibold text-warn">Order Soon (~{c.recommendedOrderKg.toLocaleString("en-IN")} kg)</span>}
                          {c.poAction === "PUSH_SALES" && <span className="text-brand">Stop buying · Push sales</span>}
                          {c.poAction === "OK" && <span className="text-muted">Healthy</span>}
                        </td>
                      </tr>
                    );
                  })}
                  {snap.stockCells.length === 0 && (
                    <tr><td colSpan={8} className="p-6 text-center text-muted">No stock lines match the current filter.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 2: Forecast, Targets & 5-Yr Comparison */}
      {tab === "forecast" && (
        <div id="targets" className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Next Quarter 3-Layer Forecast" aside={<Badge tone="info">{snap.quarterBounds.label}</Badge>}>
              <div className="space-y-3 p-5 text-[0.92rem]">
                <div className="flex justify-between"><span>1. Confirmed (Open POs not dispatched)</span><span className="font-semibold">{inrCompact(snap.nextQuarterForecast.confirmedInr)}</span></div>
                <div className="flex justify-between"><span>2. Likely (Open Quotes × {snap.nextQuarterForecast.winRatePct}% win rate)</span><span className="font-semibold">{inrCompact(snap.nextQuarterForecast.likelyInr)}</span></div>
                <div className="flex justify-between"><span>3. Expected Repeat (Buying gap cycle)</span><span className="font-semibold">{inrCompact(snap.nextQuarterForecast.expectedRepeatInr)}</span></div>
                <div className="flex justify-between border-t border-line pt-3 text-[1rem] font-bold">
                  <span>Total Forecast vs {mode} Target</span>
                  <span>{inrCompact(snap.nextQuarterForecast.totalForecastInr)} / {inrCompact(snap.nextQuarterForecast.targetInr)}</span>
                </div>
              </div>
            </Card>

            <Card title="Same Quarter — Last 5 Years (FY Basis)">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-line bg-surface/50">
                    <tr><Th>FY Quarter</Th><Th right>Sales (INR)</Th><Th right>Est. GP (INR)</Th><Th right>Tonnage (t)</Th></tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {snap.pastSales.fiveYearSameQuarter.map((r) => (
                      <tr key={r.fyLabel}>
                        <td className={td + " font-semibold"}>{r.fyLabel}</td>
                        <td className={td + " text-right"}>{inrCompact(r.salesInr)}</td>
                        <td className={td + " text-right text-ok"}>{inrCompact(r.gpInr)}</td>
                        <td className={td + " text-right"}>{r.tonnage} t</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <Card title="Sales Targets per Person (Conservative / Aggressive, New Customers & Debtor Days)" aside={targetMsg ? <span className="text-[0.82rem] font-semibold text-ok">{targetMsg}</span> : null}>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50">
                  <tr>
                    <Th>Person</Th>
                    <Th>Co.</Th>
                    <Th right>Conservative (₹)</Th>
                    <Th right>Aggressive (₹)</Th>
                    <Th right>New Cust.</Th>
                    <Th right>Debtor Days</Th>
                    <Th right>Forecast (₹)</Th>
                    <Th info={false}>Action</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {targets.map((row, idx) => {
                    const key = `${row.company}-${row.salesperson}`;
                    return (
                      <tr key={key}>
                        <td className={td + " font-semibold"}>{row.salesperson}</td>
                        <td className={td}><Badge>{row.company}</Badge></td>
                        <td className={td + " text-right"}>
                          <input type="number" value={row.conservativeInr} onChange={(e) => setTargets((p) => p.map((x, j) => (j === idx ? { ...x, conservativeInr: Number(e.target.value) } : x)))}
                            className="w-28 rounded border border-line bg-field px-2 py-1 text-right text-[0.86rem]" />
                        </td>
                        <td className={td + " text-right"}>
                          <input type="number" value={row.aggressiveInr} onChange={(e) => setTargets((p) => p.map((x, j) => (j === idx ? { ...x, aggressiveInr: Number(e.target.value) } : x)))}
                            className="w-28 rounded border border-line bg-field px-2 py-1 text-right text-[0.86rem]" />
                        </td>
                        <td className={td + " text-right"}>
                          <input type="number" value={row.newCustomersTarget} onChange={(e) => setTargets((p) => p.map((x, j) => (j === idx ? { ...x, newCustomersTarget: Number(e.target.value) } : x)))}
                            className="w-16 rounded border border-line bg-field px-2 py-1 text-right text-[0.86rem]" />
                        </td>
                        <td className={td + " text-right"}>
                          <input type="number" value={row.debtorDaysTarget} onChange={(e) => setTargets((p) => p.map((x, j) => (j === idx ? { ...x, debtorDaysTarget: Number(e.target.value) } : x)))}
                            className="w-16 rounded border border-line bg-field px-2 py-1 text-right text-[0.86rem]" />
                        </td>
                        <td className={td + " text-right font-semibold"}>{inrCompact(row.forecastInr)}</td>
                        <td className={td}>
                          <button type="button" onClick={() => void saveTargetRow(row)} disabled={savingTarget === key} className="inline-flex items-center gap-1 rounded border border-line bg-card px-2.5 py-1 text-[0.78rem] font-semibold hover:border-brand">
                            <Save className="h-3 w-3" /> {savingTarget === key ? "..." : "Save"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: Customers, Dream 11 & Funnel */}
      {tab === "customers" && (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Dream 11 (4 Grow / 4 Win back / 3 Crack)">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-line bg-surface/50">
                    <tr><Th>Slot</Th><Th>Customer</Th><Th>Owner</Th><Th right>Score</Th></tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {snap.dream11.map((d, i) => (
                      <tr key={i}>
                        <td className={td}><Badge tone={d.slot === "Grow" ? "ok" : d.slot === "Win back" ? "warning" : "info"}>{d.slot}</Badge></td>
                        <td className={td + " font-semibold"}>{d.customer}<span className="block text-[0.76rem] font-normal text-muted">{d.note}</span></td>
                        <td className={td}>{d.salesperson} ({d.company})</td>
                        <td className={td + " text-right font-bold"}>{d.score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <div className="space-y-6">
              <Card title="Enquiry → Quote → Order Funnel (P7)">
                <div className="grid grid-cols-3 gap-3 p-5 text-center">
                  <div className="rounded-lg bg-surface p-3"><p className="text-[0.72rem] uppercase text-muted">Enquiries</p><p className="mt-1 font-display text-xl font-bold">{snap.funnel.enquiries}</p></div>
                  <div className="rounded-lg bg-surface p-3"><p className="text-[0.72rem] uppercase text-muted">Quoted ({snap.funnel.enquiryToQuotePct}%)</p><p className="mt-1 font-display text-xl font-bold">{snap.funnel.quoted}</p></div>
                  <div className="rounded-lg bg-surface p-3"><p className="text-[0.72rem] uppercase text-muted">Won ({snap.funnel.quoteToOrderPct}%)</p><p className="mt-1 font-display text-xl font-bold text-ok">{snap.funnel.won}</p></div>
                </div>
                <p className="border-t border-line px-5 py-2.5 text-[0.82rem] text-muted">Avg hours from enquiry to first quote: <strong>{snap.funnel.avgHoursToQuote} hrs</strong></p>
              </Card>

              <Card title="Future Top Customers (Rising Signals — P5)">
                <ul className="divide-y divide-line">
                  {snap.futureTopCustomers.map((fc) => (
                    <li key={fc.customer} className="flex items-center justify-between px-5 py-3 text-[0.88rem]">
                      <div><p className="font-semibold">{fc.customer}</p><p className="text-[0.76rem] text-muted">{fc.signal}</p></div>
                      <span className="font-semibold text-brand">{inrCompact(fc.openQuotesInr)}</span>
                    </li>
                  ))}
                  {snap.futureTopCustomers.length === 0 && <li className="p-5 text-center text-muted">No rising quote signals yet.</li>}
                </ul>
              </Card>
            </div>
          </div>

          <Card title="Top 20 Customers by Gross Profit (Last 12 Months — P4)">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50">
                  <tr><Th>Customer</Th><Th right>Sales</Th><Th right>Gross Profit</Th><Th right>Orders</Th><Th right>Avg Pay Days</Th><Th right>Owed</Th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {snap.topCustomers.map((c) => (
                    <tr key={c.customer}>
                      <td className={td + " font-semibold"}>{c.customer}</td>
                      <td className={td + " text-right"}>{inrCompact(c.salesInr)}</td>
                      <td className={td + " text-right font-semibold text-ok"}>{inrCompact(c.gpInr)}</td>
                      <td className={td + " text-right"}>{c.orders}</td>
                      <td className={td + " text-right"}>{c.avgPayDays}d</td>
                      <td className={td + " text-right"}>{inrCompact(c.owedInr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: GP, Receivables, Suppliers & Delivery */}
      {tab === "finance" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Receivables Ageing & Slowing Payers (P8)">
            <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4">
              {snap.receivables.buckets.map((b) => (
                <div key={b.label} className="rounded-lg border border-line bg-surface/50 p-3">
                  <p className="text-[0.72rem] font-semibold uppercase text-muted">{b.label}</p>
                  <p className="mt-1 font-display text-lg font-bold">{inrCompact(b.amountInr)}</p>
                  <p className="text-[0.74rem] text-muted">{b.count} bills</p>
                </div>
              ))}
            </div>
            <div className="border-t border-line px-5 py-3">
              <p className="mb-2 text-[0.78rem] font-semibold uppercase tracking-wider text-muted">Slowing Payers (&gt;30d overdue)</p>
              <ul className="space-y-1.5 text-[0.86rem]">
                {snap.receivables.slowingPayers.map((sp) => (
                  <li key={sp.customer} className="flex justify-between">
                    <span>{sp.customer} <span className="text-[0.76rem] text-bad">({sp.overdueDays}d)</span></span>
                    <span className="font-semibold">{inrCompact(sp.owedInr)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>

          <Card title="GP Leaderboard by Grade & Salesperson (P9)">
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <div>
                <p className="mb-2 text-[0.76rem] font-semibold uppercase text-muted">Top Grades by GP</p>
                <ul className="space-y-1.5 text-[0.85rem]">
                  {snap.gpLeaderboard.byGrade.map((g) => (
                    <li key={g.name} className="flex justify-between"><span>{g.name}</span><span className="font-semibold text-ok">{inrCompact(g.gpInr)}</span></li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="mb-2 text-[0.76rem] font-semibold uppercase text-muted">Top Salespersons by GP</p>
                <ul className="space-y-1.5 text-[0.85rem]">
                  {snap.gpLeaderboard.bySalesperson.map((s) => (
                    <li key={s.name} className="flex justify-between"><span>{s.name}</span><span className="font-semibold text-ok">{inrCompact(s.gpInr)}</span></li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>

          <Card title="Supplier & Sourcing Tracker (P11)">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50"><tr><Th>Supplier</Th><Th right>Avg ₹/kg</Th><Th right>Lead</Th><Th right>Spend</Th></tr></thead>
                <tbody className="divide-y divide-line">
                  {snap.suppliers.map((s) => (
                    <tr key={s.vendor}><td className={td + " font-semibold"}>{s.vendor}</td><td className={td + " text-right"}>{s.lastRatePerKg > 0 ? `₹${s.lastRatePerKg}` : "—"}</td><td className={td + " text-right"}>{s.avgDeliveryDays}d</td><td className={td + " text-right"}>{inrCompact(s.totalSpendInr)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Order Delivery Health (P12)" aside={<Badge tone={snap.deliveryHealth.pastDeliveryDate > 0 ? "warning" : "ok"}>{snap.deliveryHealth.onTimePct}% On-time</Badge>}>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50"><tr><Th>Salesperson</Th><Th right>Open</Th><Th right>Past Due</Th><Th right>On-time %</Th></tr></thead>
                <tbody className="divide-y divide-line">
                  {snap.deliveryHealth.byPerson.map((d) => (
                    <tr key={d.salesperson}><td className={td + " font-semibold"}>{d.salesperson}</td><td className={td + " text-right"}>{d.open}</td><td className={td + " text-right text-bad"}>{d.late}</td><td className={td + " text-right"}>{d.onTimePct}%</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 5: Scorecards */}
      {tab === "scorecards" && (
        <div className="grid gap-6 lg:grid-cols-3">
          {[
            { title: "Team Members Scorecard", items: snap.scorecards.teamMembers },
            { title: "Sales Partners / Suppliers Scorecard", items: snap.scorecards.salesPartners },
            { title: "Operations Scorecard", items: snap.scorecards.operations },
          ].map((group) => (
            <Card key={group.title} title={group.title}>
              <div className="divide-y divide-line">
                {group.items.map((item) => (
                  <div key={`${item.name}-${item.sub}`} className="p-4">
                    <div className="flex items-center justify-between">
                      <div><p className="font-semibold">{item.name}</p><p className="text-[0.76rem] text-muted">{item.sub}</p></div>
                      <Badge tone={item.status === "green" ? "ok" : item.status === "yellow" ? "warning" : "error"}>{item.score}/100</Badge>
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-2 text-[0.76rem]">
                      {item.metrics.map((m) => (
                        <div key={m.label} className="rounded bg-surface px-2 py-1">
                          <span className="block text-muted">{m.label}</span>
                          <span className="font-semibold text-ink">{m.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* TAB 6: Alerts, Prompts & Section 5 Readiness */}
      {tab === "alerts" && (
        <div id="alerts" className="space-y-6">
          <Card title="Active Triggered Alerts">
            <div className="divide-y divide-line">
              {snap.activeAlerts.map((a, i) => (
                <div key={i} className="flex flex-col gap-1 p-4">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-semibold">
                      <AlertTriangle className={"h-4 w-4 " + (a.severity === "red" ? "text-bad" : "text-warn")} />
                      {a.title}
                    </span>
                    <Badge tone={a.severity === "red" ? "error" : "warning"}>{a.action}</Badge>
                  </div>
                  <p className="text-[0.86rem] text-muted">{a.detail}</p>
                  {a.promptPreview && <p className="mt-1 rounded bg-surface px-3 py-1.5 text-[0.78rem] text-ink"><strong>AI Prompt:</strong> {a.promptPreview}</p>}
                </div>
              ))}
              {snap.activeAlerts.length === 0 && <p className="p-5 text-center text-muted">No active alerts right now.</p>}
            </div>
          </Card>

          <Card title="Notification Trigger Logic & Customizable AI Prompts">
            <div className="divide-y divide-line">
              {alertRules.map((r) => (
                <div key={r.code} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold flex items-center gap-2"><Bell className="h-4 w-4 text-brand" />{r.title} <span className="text-[0.74rem] text-muted">({r.code})</span></p>
                      <p className="text-[0.82rem] text-muted">Trigger: {r.conditionSummary} · Cooldown: {r.cooldownHours}h · Channels: {r.channels.join(", ")}</p>
                    </div>
                    <button type="button" disabled={savingAlert === r.code} onClick={() => void toggleAlertRule(r.code, !r.enabled, r.promptTemplate)}
                      className={"rounded-md px-3 py-1 text-[0.8rem] font-semibold " + (r.enabled ? "bg-ok-soft text-ok" : "bg-surface text-muted")}>
                      {r.enabled ? "Enabled" : "Paused"}
                    </button>
                  </div>
                  <textarea value={r.promptTemplate} onChange={(e) => setAlertRules((prev) => prev.map((x) => (x.code === r.code ? { ...x, promptTemplate: e.target.value } : x)))}
                    rows={2} className="w-full rounded-md border border-line bg-field p-2 text-[0.82rem]" />
                  <div className="flex justify-end">
                    <button type="button" disabled={savingAlert === r.code} onClick={() => void toggleAlertRule(r.code, r.enabled, r.promptTemplate)}
                      className="inline-flex items-center gap-1 rounded border border-line bg-card px-2.5 py-1 text-[0.78rem] font-semibold hover:border-brand">
                      <Save className="h-3 w-3" /> Save Prompt
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Section 5 Readiness Checklist (Client Data Prerequisites)">
            <div className="divide-y divide-line">
              {snap.readiness.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-4 px-5 py-3 text-[0.88rem]">
                  <div>
                    <p className="font-semibold">{item.id}. {item.item}</p>
                    <p className="text-[0.78rem] text-muted">{item.why} · Owner: {item.owner} · {item.detail}</p>
                  </div>
                  <Badge tone={item.status === "ready" ? "ok" : item.status === "partial" ? "warning" : "neutral"}>
                    {item.status === "ready" ? <CheckCircle2 className="mr-1 h-3 w-3" /> : <Clock className="mr-1 h-3 w-3" />}
                    {item.status}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
