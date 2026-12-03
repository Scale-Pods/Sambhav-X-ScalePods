"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Bell, CheckCircle2, Clock, Loader2, Save, Sparkles } from "lucide-react";
import { Badge, Card, Stat, Th, td } from "@/components/ui";
import type { ForecastingSnapshot, SalesTargetRow, StockZone } from "@/lib/forecasting";

const inr = (v: number) => "₹" + Math.round(v).toLocaleString("en-IN");
const inrCompact = (v: number) => {
  const abs = Math.abs(v);
  if (abs >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `₹${(v / 1e5).toFixed(2)} L`;
  return inr(v);
};
const money = (v: number | null) => (v == null ? "Not available" : inrCompact(v));
const kg = (v: number) => v.toLocaleString("en-IN");

const ZONE_BADGE: Record<StockZone, { tone: "error" | "warning" | "ok" | "info" | "neutral"; label: string }> = {
  red: { tone: "error", label: "RED (<1m)" },
  yellow: { tone: "warning", label: "YELLOW (1–2m)" },
  green: { tone: "ok", label: "GREEN (2–6m)" },
  excess: { tone: "info", label: "EXCESS (>6m)" },
  idle: { tone: "neutral", label: "NO SALE IN 1 YR" },
};
const SHOWN = 80; // stock lines on screen before "show all"

type TabId = "stock" | "forecast" | "customers" | "finance" | "scorecards" | "alerts";
const Note = ({ children }: { children: React.ReactNode }) => <p className="border-t border-line px-5 py-2.5 text-[0.8rem] leading-relaxed text-muted">{children}</p>;
const Empty = ({ cols, children }: { cols: number; children: React.ReactNode }) => <tr><td colSpan={cols} className="p-6 text-center text-muted">{children}</td></tr>;

export function ForecastingClient({ initial, canEdit }: { initial: ForecastingSnapshot; canEdit: boolean }) {
  const router = useRouter();
  const [snap, setSnap] = useState<ForecastingSnapshot>(initial);
  const [tab, setTab] = useState<TabId>("stock");
  const [allStock, setAllStock] = useState(false);

  const [fyQuarter, setFyQuarter] = useState(initial.filter.fyQuarter);
  const [company, setCompany] = useState(initial.filter.company);
  const [salesperson, setSalesperson] = useState(initial.filter.salesperson ?? "");
  const [grade, setGrade] = useState(initial.filter.grade ?? "");
  const [thickness, setThickness] = useState(initial.filter.thicknessMm != null ? String(initial.filter.thicknessMm) : "");
  const [customer, setCustomer] = useState(initial.filter.customer ?? "");
  const [mode, setMode] = useState(initial.filter.targetMode);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const [predicting, setPredicting] = useState(false);
  const [prediction, setPrediction] = useState<{ analysis: string; provider: string; generatedAt: string } | null>(null);

  const [targets, setTargets] = useState<SalesTargetRow[]>(initial.targets);
  const [savingTarget, setSavingTarget] = useState<string | null>(null);
  const [targetMsg, setTargetMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [alertRules, setAlertRules] = useState(initial.alertRules);
  const [savingAlert, setSavingAlert] = useState<string | null>(null);
  const [alertMsg, setAlertMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const errorOf = async (res: Response, fallback: string) => ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? fallback;

  async function applyFilters(nextMode = mode) {
    setLoading(true);
    setProblem(null);
    try {
      const params = new URLSearchParams({ q: fyQuarter, company, mode: nextMode });
      if (salesperson) params.set("salesperson", salesperson);
      if (grade) params.set("grade", grade);
      if (thickness) params.set("thickness", thickness);
      if (customer) params.set("customer", customer);
      const res = await fetch(`/api/forecast?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) { setProblem(await errorOf(res, "The figures could not be loaded.")); return; }
      const next = (await res.json()) as ForecastingSnapshot;
      setSnap(next);
      setTargets(next.targets);
      setAlertRules(next.alertRules);
      setPrediction(null);
      router.replace(`/forecasting?${params.toString()}`, { scroll: false });
    } catch {
      setProblem("The figures could not be loaded. Check the connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function runPrediction() {
    setPredicting(true);
    setProblem(null);
    try {
      const res = await fetch("/api/forecast/predict", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fyQuarter, company, mode }),
      });
      if (res.ok) setPrediction(await res.json());
      else setProblem(await errorOf(res, "The AI could not answer."));
    } finally {
      setPredicting(false);
    }
  }

  async function saveTargetRow(row: SalesTargetRow) {
    const key = `${row.company}-${row.salesperson}`;
    setSavingTarget(key);
    setTargetMsg(null);
    try {
      const res = await fetch("/api/forecast/targets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(row) });
      if (res.ok) {
        await applyFilters();
        setTargetMsg({ ok: true, text: `Saved target for ${row.salesperson} (${row.company})` });
      } else setTargetMsg({ ok: false, text: await errorOf(res, "Not saved.") });
    } finally {
      setSavingTarget(null);
    }
  }

  async function saveRule(code: string, enabled: boolean, promptTemplate: string) {
    setSavingAlert(code);
    setAlertMsg(null);
    try {
      const res = await fetch("/api/forecast/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, enabled, promptTemplate }) });
      if (res.ok) {
        setAlertRules((prev) => prev.map((r) => (r.code === code ? { ...r, enabled, promptTemplate } : r)));
        setAlertMsg({ ok: true, text: "Saved" });
      } else setAlertMsg({ ok: false, text: await errorOf(res, "Not saved.") });
    } finally {
      setSavingAlert(null);
    }
  }

  const tabs: { id: TabId; label: string }[] = [
    { id: "stock", label: "Stock cover & ordering (P3, P10)" },
    { id: "forecast", label: "Forecast, targets & history (P1, P2)" },
    { id: "customers", label: "Customers, Dream 11 & funnel (P4–P7)" },
    { id: "finance", label: "Money, sales, suppliers & delivery (P8–P12)" },
    { id: "scorecards", label: "Scorecards" },
    { id: "alerts", label: "Alerts & what is missing" },
  ];

  const s = snap.stockSummary;
  const f = snap.nextQuarterForecast;
  const cells = allStock ? snap.stockCells : snap.stockCells.slice(0, SHOWN);
  const field = "mt-1 w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.86rem] text-ink";
  const msg = (m: { ok: boolean; text: string } | null) => (m ? <span className={"text-[0.82rem] font-semibold " + (m.ok ? "text-ok" : "text-bad")}>{m.text}</span> : null);

  return (
    <div className="space-y-6">
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <label className="text-[0.76rem] font-semibold text-muted">
            Forecast quarter
            <select value={fyQuarter} onChange={(e) => setFyQuarter(e.target.value)} className={field}>
              {snap.quarters.map((qtr) => <option key={qtr} value={qtr}>{qtr}</option>)}
            </select>
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Company
            <select value={company} onChange={(e) => setCompany(e.target.value as "BOTH" | "SPF" | "SAI")} className={field}>
              <option value="BOTH">Both (SPF + Sai)</option>
              <option value="SPF">SPF only</option>
              <option value="SAI">Sai Steel only</option>
            </select>
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Salesperson
            <select value={salesperson} onChange={(e) => setSalesperson(e.target.value)} className={field}>
              <option value="">Everyone</option>
              {snap.persons.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Grade (stock)
            <input value={grade} onChange={(e) => setGrade(e.target.value)} placeholder="e.g. GR 11" className={field} />
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Thickness (mm)
            <input value={thickness} onChange={(e) => setThickness(e.target.value)} placeholder="e.g. 16" type="number" className={field} />
          </label>
          <label className="text-[0.76rem] font-semibold text-muted">
            Customer
            <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Any customer" className={field} />
          </label>
          <div className="flex flex-col justify-end gap-1.5">
            <div className="flex rounded-md border border-line bg-surface p-0.5 text-[0.78rem]">
              {(["conservative", "aggressive"] as const).map((m) => (
                <button key={m} type="button" onClick={() => { setMode(m); void applyFilters(m); }}
                  className={"flex-1 rounded py-1 font-semibold capitalize " + (mode === m ? "bg-card text-brand shadow-sm" : "text-muted")}>{m}</button>
              ))}
            </div>
            <button type="button" onClick={() => void applyFilters()} disabled={loading} className="inline-flex items-center justify-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-[0.84rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Apply
            </button>
          </div>
        </div>
      </Card>

      {problem && <Card className="border-bad p-4 text-[0.9rem] text-bad">{problem}</Card>}
      {snap.warnings.length > 0 && (
        <Card className="p-4 text-[0.9rem] text-warn">
          Some figures could not be loaded and are missing below: {snap.warnings.join(", ")}.
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Stock value (at purchase rate)" value={money(s.totalValueInr)} sub={s.totalValueInr == null ? `${kg(s.totalKg)} kg · purchase rates are for the owner and administrators` : `${kg(s.totalKg)} kg, rate known for ${s.valuedPct}% · interest ${money(s.monthlyInterestInr)}/month`} />
        <Stat label="Low stock lines" value={`${s.redCount} red`} tone="accent" sub={`${s.yellowCount} yellow · ${s.greenCount} green · ${s.excessCount} excess · ${s.idleCount} not sold in a year`} />
        <Stat label={`Forecast ${snap.quarterBounds.label}`} value={inrCompact(f.totalForecastInr)} sub={f.targetInr == null ? "No target entered" : `${mode} target ${inrCompact(f.targetInr)}`} />
        <Stat label="Overdue from customers" value={inrCompact(snap.receivables.overdueInr)} sub={`Unpaid bills are ${snap.receivables.avgAgeDays ?? "-"} days old on average${snap.receivables.targetDebtorDays ? ` · target ${snap.receivables.targetDebtorDays}` : ""}`} />
      </div>

      <Card title="AI reading of these figures" aside={
        <button type="button" onClick={() => void runPrediction()} disabled={predicting} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-[0.82rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
          {predicting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {predicting ? "Reading…" : "Run"}
        </button>
      }>
        <div className="p-5 text-[0.9rem] leading-relaxed text-ink">
          {prediction ? (
            <div className="space-y-2 whitespace-pre-wrap">
              {prediction.analysis}
              <p className="pt-1 text-[0.76rem] text-muted">Written by {prediction.provider} from the figures on this page. Check anything important.</p>
            </div>
          ) : (
            <p className="text-muted">Sends the totals shown on this page (no mail, no customer contact details) to the AI and asks for a short action plan.</p>
          )}
        </div>
      </Card>

      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)}
            className={"rounded-lg px-3.5 py-2 text-[0.84rem] font-semibold transition-colors " + (tab === t.id ? "bg-brand text-white" : "border border-line bg-card text-muted hover:text-ink")}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "stock" && (
        <div id="stock-grid" className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-[0.74rem] font-semibold uppercase tracking-wider text-muted">In stock 6–12 months</p>
              <p className="mt-1 font-display text-2xl font-bold">{kg(s.deadStock6mKg)} kg</p>
            </Card>
            <Card className="p-4">
              <p className="text-[0.74rem] font-semibold uppercase tracking-wider text-muted">In stock over 1 year</p>
              <p className="mt-1 font-display text-2xl font-bold text-bad">{kg(s.deadStock1yKg)} kg</p>
            </Card>
            <Card className="p-4">
              <p className="text-[0.74rem] font-semibold uppercase tracking-wider text-muted">Interest a month on stock over 6 months</p>
              <p className="mt-1 font-display text-2xl font-bold text-accent">{money(s.deadStockInterestMonthlyInr)}</p>
            </Card>
          </div>

          <Card title="Cover and ordering, by grade and thickness" aside={<span className="text-[0.8rem] text-muted">{snap.stockCells.length} lines</span>}>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50">
                  <tr><Th>Grade</Th><Th right>Size (mm)</Th><Th right>Stock (kg)</Th><Th right>From mill (kg)</Th><Th right>Sold a month (kg)</Th><Th right>Value</Th><Th right>Cover (months)</Th><Th>Zone</Th><Th>What to do</Th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {cells.map((c) => (
                    <tr key={`${c.grade}-${c.thicknessMm}`} className="hover:bg-surface/40">
                      <td className={td + " font-semibold"}>{c.grade}</td>
                      <td className={td + " text-right"}>{c.thicknessMm}</td>
                      <td className={td + " text-right"}>{kg(c.stockKg)}</td>
                      <td className={td + " text-right text-muted"}>{c.incomingMillKg ? kg(c.incomingMillKg) : "-"}</td>
                      <td className={td + " text-right text-muted"}>{c.avgMonthlySoldKg ? kg(c.avgMonthlySoldKg) : "-"}</td>
                      <td className={td + " text-right"}>{c.stockValueInr == null ? "No rate" : inrCompact(c.stockValueInr)}</td>
                      <td className={td + " text-right font-semibold"}>{c.monthsOfCover ?? "-"}</td>
                      <td className={td}><Badge tone={ZONE_BADGE[c.zone].tone}>{ZONE_BADGE[c.zone].label}</Badge></td>
                      <td className={td}>
                        {c.poAction === "ORDER_NOW" && <span className="font-semibold text-bad">Order now{c.recommendedOrderKg ? ` (~${kg(c.recommendedOrderKg)} kg)` : ""}</span>}
                        {c.poAction === "ORDER_SOON" && <span className="font-semibold text-warn">Order soon (~{kg(c.recommendedOrderKg)} kg)</span>}
                        {c.poAction === "PUSH_SALES" && <span className="text-brand">Do not buy · sell this</span>}
                        {c.poAction === "OK" && <span className="text-muted">Enough</span>}
                      </td>
                    </tr>
                  ))}
                  {snap.stockCells.length === 0 && <Empty cols={9}>No stock lines match the filter.</Empty>}
                </tbody>
              </table>
            </div>
            {snap.stockCells.length > SHOWN && (
              <button type="button" onClick={() => setAllStock((v) => !v)} className="w-full border-t border-line py-2.5 text-[0.85rem] font-semibold text-brand hover:underline">
                {allStock ? "Show fewer" : `Show all ${snap.stockCells.length} lines`}
              </button>
            )}
            <Note>
              Cover = (stock + pending mill order) ÷ average sold a month (the higher of the last 3 and last 12 months). Plates in the stock book only. Open customer orders are not subtracted.
              Value uses the purchase rate in the stock sheet, or the grade&apos;s average rate where a plate has none.
              {s.unmatchedMillKg > 0 ? ` ${kg(s.unmatchedMillKg)} kg of pending mill orders could not be matched to a stock size.` : ""}
            </Note>
          </Card>
        </div>
      )}

      {tab === "forecast" && (
        <div id="targets" className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Sales forecast" aside={<Badge tone="info">{snap.quarterBounds.label}</Badge>}>
              <div className="space-y-3 p-5 text-[0.92rem]">
                <div className="flex justify-between gap-3"><span>1. Confirmed: open order lines<span className="block text-[0.76rem] text-muted">{f.openLines} lines at order rate × quantity{f.unpricedLines ? `, ${f.unpricedLines} without a rate left out` : ""}</span></span><span className="font-semibold">{inrCompact(f.confirmedInr)}</span></div>
                <div className="flex justify-between gap-3"><span>2. Likely: open quotations<span className="block text-[0.76rem] text-muted">{f.likelyWhy}</span></span><span className="font-semibold">{money(f.likelyInr)}</span></div>
                <div className="flex justify-between gap-3"><span>3. Repeat: usual quarter of repeat customers<span className="block text-[0.76rem] text-muted">{f.repeatCustomers} customers who bought in 2 or more of the last 4 quarters. May overlap with open orders.</span></span><span className="font-semibold">{inrCompact(f.expectedRepeatInr)}</span></div>
                <div className="flex justify-between border-t border-line pt-3 text-[1rem] font-bold">
                  <span>Total</span><span>{inrCompact(f.totalForecastInr)}</span>
                </div>
                <div className="flex justify-between text-muted"><span className="capitalize">{mode} target</span><span>{f.targetInr == null ? "Not entered" : `${inrCompact(f.targetInr)} (${f.gapInr! >= 0 ? "ahead by" : "short by"} ${inrCompact(Math.abs(f.gapInr!))})`}</span></div>
              </div>
              <Note>Amounts are without GST (payment-sheet amounts ÷ 1.18).</Note>
            </Card>

            <Card title="The same quarter in earlier years">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-line bg-surface/50">
                    <tr><Th>Quarter</Th><Th right>Sales (with GST)</Th><Th right>Gross profit</Th><Th right>Plates sold</Th></tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {snap.pastSales.fiveYearSameQuarter.map((r) => (
                      <tr key={r.fyLabel}>
                        <td className={td + " font-semibold"}>{r.fyLabel}</td>
                        <td className={td + " text-right"}>{r.salesInr == null ? "No data" : inrCompact(r.salesInr)}</td>
                        <td className={td + " text-right"}>{r.gpInr == null ? "-" : inrCompact(r.gpInr)}</td>
                        <td className={td + " text-right"}>{r.tonnage == null ? "-" : `${r.tonnage} t`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Note>
                Last completed quarter ({snap.pastSales.label}): sales {inrCompact(snap.pastSales.salesInr)}, {snap.pastSales.tonnage} t of plates
                {snap.pastSales.grossProfitInr == null ? "" : `, gross profit ${inrCompact(snap.pastSales.grossProfitInr)}`}.
                Sales come from the payment sheets. Gross profit is Tally basic sales less basic purchases of the quarter, only for the company that syncs Tally. It turns negative in a quarter where more was bought than sold, so read it with that in mind.
              </Note>
            </Card>
          </div>

          <Card title={`Targets per person for ${snap.quarterBounds.label}`} aside={msg(targetMsg)}>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50">
                  <tr><Th>Person</Th><Th>Co.</Th><Th right>Conservative (₹)</Th><Th right>Aggressive (₹)</Th><Th right>New customers</Th><Th right>Debtor days</Th><Th right>Forecast</Th><Th info={false}>Action</Th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {targets.map((row, idx) => {
                    const key = `${row.company}-${row.salesperson}`;
                    const num = (field_: "conservativeInr" | "aggressiveInr" | "newCustomersTarget" | "debtorDaysTarget", w: string) => (
                      <input type="number" min={0} disabled={!canEdit} value={row[field_]} onChange={(e) => setTargets((p) => p.map((x, j) => (j === idx ? { ...x, [field_]: Number(e.target.value) } : x)))}
                        className={`${w} rounded border border-line bg-field px-2 py-1 text-right text-[0.86rem] disabled:opacity-60`} />
                    );
                    return (
                      <tr key={key}>
                        <td className={td + " font-semibold"}>{row.salesperson}</td>
                        <td className={td}><Badge>{row.company}</Badge></td>
                        <td className={td + " text-right"}>{num("conservativeInr", "w-28")}</td>
                        <td className={td + " text-right"}>{num("aggressiveInr", "w-28")}</td>
                        <td className={td + " text-right"}>{num("newCustomersTarget", "w-16")}</td>
                        <td className={td + " text-right"}>{num("debtorDaysTarget", "w-16")}</td>
                        <td className={td + " text-right font-semibold"}>{inrCompact(row.forecastInr)}{row.attainmentPct != null ? <span className="block text-[0.74rem] font-normal text-muted">{row.attainmentPct}% of target</span> : null}</td>
                        <td className={td}>
                          <button type="button" onClick={() => void saveTargetRow(row)} disabled={!canEdit || savingTarget === key} className="inline-flex items-center gap-1 rounded border border-line bg-card px-2.5 py-1 text-[0.78rem] font-semibold hover:border-brand disabled:opacity-50">
                            <Save className="h-3 w-3" /> {savingTarget === key ? "…" : "Save"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {targets.length === 0 && <Empty cols={8}>No one matches the filter.</Empty>}
                </tbody>
              </table>
            </div>
            {!canEdit && <Note>Only the owner or an administrator can change targets.</Note>}
          </Card>
        </div>
      )}

      {tab === "customers" && (
        <div className="space-y-6">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Dream 11 (4 grow · 4 win back · 3 crack)">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-line bg-surface/50"><tr><Th>Slot</Th><Th>Customer</Th><Th>Salesperson</Th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {snap.dream11.map((d) => (
                      <tr key={`${d.slot}-${d.customer}`}>
                        <td className={td}><Badge tone={d.slot === "Grow" ? "ok" : d.slot === "Win back" ? "warning" : "info"}>{d.slot}</Badge></td>
                        <td className={td + " font-semibold"}>{d.customer}<span className="block text-[0.76rem] font-normal text-muted">{d.note}</span></td>
                        <td className={td}>{d.salesperson ?? "-"}</td>
                      </tr>
                    ))}
                    {snap.dream11.length === 0 && <Empty cols={3}>No accounts match.</Empty>}
                  </tbody>
                </table>
              </div>
              <Note>Grow: bought most in the last 90 days. Win back: bought before, nothing for 120 days. Crack: quoted often, never invoiced under that name (a name spelt differently can appear here by mistake).</Note>
            </Card>

            <div className="space-y-6">
              <Card title={`Enquiry → quotation → order, last ${snap.funnel.days} days`}>
                <div className="grid grid-cols-2 gap-3 p-5 text-center sm:grid-cols-4">
                  {([["Leads", snap.funnel.leads], ["Quotations", snap.funnel.quotations], ["Orders", snap.funnel.orders], ["Quotes marked won", snap.funnel.quotesMarkedWon]] as const).map(([label, v]) => (
                    <div key={label} className="rounded-lg bg-surface p-3"><p className="text-[0.72rem] uppercase text-muted">{label}</p><p className="mt-1 font-display text-xl font-bold">{kg(v)}</p></div>
                  ))}
                </div>
                <Note>These are separate counts, not one trail: quotations are rarely marked won or lost, so a conversion rate cannot be worked out yet.</Note>
              </Card>

              <Card title="Rising enquirers">
                <ul className="divide-y divide-line">
                  {snap.futureTopCustomers.map((fc) => (
                    <li key={fc.customer} className="flex items-center justify-between gap-3 px-5 py-3 text-[0.88rem]">
                      <p className="font-semibold">{fc.customer}</p>
                      <span className="shrink-0 text-muted">{fc.recentQuotes} quotations in 90 days (before: {fc.earlierQuotes})</span>
                    </li>
                  ))}
                  {snap.futureTopCustomers.length === 0 && <li className="p-5 text-center text-muted">No customer outside the top 10 is enquiring more than before.</li>}
                </ul>
              </Card>
            </div>
          </div>

          <Card title="Top 20 customers by sales, last 12 months">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50"><tr><Th>Customer</Th><Th right>Sales</Th><Th right>Invoices</Th><Th right>Last invoice</Th><Th right>Owes</Th><Th right>Oldest overdue</Th></tr></thead>
                <tbody className="divide-y divide-line">
                  {snap.topCustomers.map((c) => (
                    <tr key={c.customer}>
                      <td className={td + " font-semibold"}>{c.customer}</td>
                      <td className={td + " text-right"}>{inrCompact(c.salesInr)}</td>
                      <td className={td + " text-right"}>{c.invoices}</td>
                      <td className={td + " text-right"}>{c.lastInvoice ?? "-"}</td>
                      <td className={td + " text-right"}>{c.owedInr ? inrCompact(c.owedInr) : "-"}</td>
                      <td className={td + " text-right"}>{c.overdueDays ? `${c.overdueDays} days` : "-"}</td>
                    </tr>
                  ))}
                  {snap.topCustomers.length === 0 && <Empty cols={6}>No sales invoices match.</Empty>}
                </tbody>
              </table>
            </div>
            <Note>Ranked by sales (with GST). Gross profit per customer is not shown: the records do not yet tie each sale to its cost.</Note>
          </Card>
        </div>
      )}

      {tab === "finance" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="What customers owe (P8)">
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
              <p className="mb-2 text-[0.78rem] font-semibold uppercase tracking-wider text-muted">Most overdue by amount (over 30 days)</p>
              <ul className="space-y-1.5 text-[0.86rem]">
                {snap.receivables.slowingPayers.map((p) => (
                  <li key={p.customer} className="flex justify-between gap-3"><span>{p.customer} <span className="text-[0.76rem] text-bad">({p.overdueDays} days)</span></span><span className="font-semibold">{inrCompact(p.owedInr)}</span></li>
                ))}
              </ul>
            </div>
            <Note>From the payment sheets, the same figures as Invoices and payments.</Note>
          </Card>

          <Card title="What sold most (P9)">
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <div>
                <p className="mb-2 text-[0.76rem] font-semibold uppercase text-muted">Grades by weight, 12 months</p>
                <ul className="space-y-1.5 text-[0.85rem]">
                  {snap.leaderboard.byGrade.map((g) => <li key={g.name} className="flex justify-between gap-3"><span>{g.name}</span><span className="font-semibold">{g.tonnes} t</span></li>)}
                </ul>
              </div>
              <div>
                <p className="mb-2 text-[0.76rem] font-semibold uppercase text-muted">Salespersons by sales, 12 months</p>
                <ul className="space-y-1.5 text-[0.85rem]">
                  {snap.leaderboard.bySalesperson.map((p) => <li key={p.name} className="flex justify-between gap-3"><span>{p.name}</span><span className="font-semibold">{inrCompact(p.salesInr)}</span></li>)}
                </ul>
              </div>
            </div>
            <Note>Gross profit by grade or person is not available yet, so weight and sales are shown instead.</Note>
          </Card>

          <Card title="Suppliers, last 12 months (P11)">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50"><tr><Th>Supplier</Th><Th right>Bills</Th><Th right>Spend</Th></tr></thead>
                <tbody className="divide-y divide-line">
                  {snap.suppliers.map((p) => <tr key={p.vendor}><td className={td + " font-semibold"}>{p.vendor}</td><td className={td + " text-right"}>{p.bills}</td><td className={td + " text-right"}>{inrCompact(p.spendInr)}</td></tr>)}
                </tbody>
              </table>
            </div>
            <Note>Rate per kg and delivery time per supplier are not recorded often enough to show.</Note>
          </Card>

          <Card title="Open orders and delivery dates (P12)" aside={snap.deliveryHealth.withinDatePct == null ? null : <Badge tone={snap.deliveryHealth.pastDeliveryDate > 0 ? "warning" : "ok"}>{snap.deliveryHealth.withinDatePct}% within date</Badge>}>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line bg-surface/50"><tr><Th>Salesperson</Th><Th right>Open</Th><Th right>Past date</Th></tr></thead>
                <tbody className="divide-y divide-line">
                  {snap.deliveryHealth.byPerson.map((d) => <tr key={d.salesperson}><td className={td + " font-semibold"}>{d.salesperson}</td><td className={td + " text-right"}>{d.open}</td><td className={td + " text-right text-bad"}>{d.late}</td></tr>)}
                </tbody>
              </table>
            </div>
            <Note>On-time delivery of finished orders is not shown: their dispatch date is not compared with the promised date yet.</Note>
          </Card>
        </div>
      )}

      {tab === "scorecards" && (
        <div className="grid gap-6 lg:grid-cols-3">
          {[
            { title: "Team", items: snap.scorecards.teamMembers },
            { title: "Suppliers", items: snap.scorecards.salesPartners },
            { title: "Operations", items: snap.scorecards.operations },
          ].map((group) => (
            <Card key={group.title} title={group.title}>
              <div className="divide-y divide-line">
                {group.items.map((item) => (
                  <div key={`${item.name}-${item.sub}`} className="p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div><p className="font-semibold">{item.name}</p><p className="text-[0.76rem] text-muted">{item.sub}</p></div>
                      {item.status !== "neutral" && <Badge tone={item.status === "green" ? "ok" : item.status === "yellow" ? "warning" : "error"}>{item.status === "green" ? "Good" : item.status === "yellow" ? "Watch" : "Act"}</Badge>}
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-2 text-[0.76rem]">
                      {item.metrics.map((m) => (
                        <div key={m.label} className="rounded bg-surface px-2 py-1"><span className="block text-muted">{m.label}</span><span className="font-semibold text-ink">{m.value}</span></div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "alerts" && (
        <div id="alerts" className="space-y-6">
          <Card title="What needs attention now">
            <div className="divide-y divide-line">
              {snap.activeAlerts.map((a) => (
                <div key={a.title} className="flex flex-col gap-1 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold"><AlertTriangle className={"h-4 w-4 " + (a.severity === "red" ? "text-bad" : "text-warn")} />{a.title}</span>
                    <Badge tone={a.severity === "red" ? "error" : "warning"}>{a.action}</Badge>
                  </div>
                  <p className="text-[0.86rem] text-muted">{a.detail}</p>
                  {a.promptPreview && <p className="mt-1 rounded bg-surface px-3 py-1.5 text-[0.78rem] text-ink"><strong>Message wording:</strong> {a.promptPreview}</p>}
                </div>
              ))}
              {snap.activeAlerts.length === 0 && <p className="p-5 text-center text-muted">Nothing needs attention right now.</p>}
            </div>
            <Note>These are shown on this screen only. Nothing is sent by e-mail or WhatsApp yet.</Note>
          </Card>

          <Card title="Alert rules and message wording" aside={msg(alertMsg)}>
            <div className="divide-y divide-line">
              {alertRules.map((r) => (
                <div key={r.code} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="flex items-center gap-2 font-semibold"><Bell className="h-4 w-4 text-brand" />{r.title}</p>
                      <p className="text-[0.82rem] text-muted">{r.conditionSummary}</p>
                    </div>
                    <button type="button" disabled={!canEdit || savingAlert === r.code} onClick={() => void saveRule(r.code, !r.enabled, r.promptTemplate)}
                      className={"rounded-md px-3 py-1 text-[0.8rem] font-semibold disabled:opacity-60 " + (r.enabled ? "bg-ok-soft text-ok" : "bg-surface text-muted")}>
                      {r.enabled ? "On" : "Off"}
                    </button>
                  </div>
                  <textarea disabled={!canEdit} value={r.promptTemplate} onChange={(e) => setAlertRules((prev) => prev.map((x) => (x.code === r.code ? { ...x, promptTemplate: e.target.value } : x)))}
                    rows={2} className="w-full rounded-md border border-line bg-field p-2 text-[0.82rem] disabled:opacity-60" />
                  {canEdit && (
                    <div className="flex justify-end">
                      <button type="button" disabled={savingAlert === r.code} onClick={() => void saveRule(r.code, r.enabled, r.promptTemplate)}
                        className="inline-flex items-center gap-1 rounded border border-line bg-card px-2.5 py-1 text-[0.78rem] font-semibold hover:border-brand">
                        <Save className="h-3 w-3" /> Save wording
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {alertRules.length === 0 && <p className="p-5 text-center text-muted">No alert rules are set up.</p>}
            </div>
          </Card>

          <Card title="What the forecasts still need">
            <div className="divide-y divide-line">
              {snap.readiness.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-4 px-5 py-3 text-[0.88rem]">
                  <div>
                    <p className="font-semibold">{item.id}. {item.item}</p>
                    <p className="text-[0.78rem] text-muted">{item.why} · {item.owner} · {item.detail}</p>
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
