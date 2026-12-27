"use client";

import { useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import type { OrderFormOptions } from "@/lib/orders";
import { offerUndo } from "@/lib/undo";

// The same fields, in the same order and words, as the Dispatch FMS order form.

const box = "w-full rounded-md border border-line bg-field px-2 py-1.5 text-[0.9rem] text-ink";
const lab = "block text-[0.8rem] text-muted";

const DOCUMENTS = ["Invoice", "Lr", "Mtc's", "Unpriced Po", "Qap", "Offer list"];
const TESTS = ["PMI", "UT", "HYDRO", "LAB"];
const TERMS = ["To pay door del", "Paid door del", "Self pick up/Ex-Works", "To pay godown del", "FOB"];
const UNITS = ["kg", "no/pc", "mtr", "ton"];

type Item = { grade: string; size: string; qty: string; unit: string; rate: string; material: string; plot: string; instructions: string };
const blank = (): Item => ({ grade: "", size: "", qty: "", unit: "kg", rate: "", material: "", plot: "", instructions: "" });

function Part({ n, title, note, children }: { n: number; title: string; note?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-card">
      <div className="border-b border-line px-4 py-3 sm:px-5">
        <h2 className="font-display text-[1.02rem] font-bold">{n}. {title}</h2>
        {note && <p className="mt-0.5 text-[0.82rem] text-muted">{note}</p>}
      </div>
      <div className="px-4 py-4 sm:px-5">{children}</div>
    </section>
  );
}

function Ticks({ label, options, chosen, onChange }: { label: string; options: string[]; chosen: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="sm:col-span-full">
      <legend className={lab}>{label}</legend>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5">
        {options.map((o) => (
          <label key={o} className="inline-flex items-center gap-1.5 text-[0.9rem] text-ink">
            <input type="checkbox" checked={chosen.includes(o)} onChange={(e) => onChange(e.target.checked ? options.filter((x) => x === o || chosen.includes(x)) : chosen.filter((x) => x !== o))} />
            {o}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function OrderForm({ options, today }: { options: OrderFormOptions; today: string }) {
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const bill = useRef<HTMLInputElement>(null);
  const [v, setV] = useState<Record<string, string>>({ order_date: today });
  const [items, setItems] = useState<Item[]>([blank()]);
  const [documents, setDocuments] = useState<string[]>([]);
  const [tests, setTests] = useState<string[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [anyway, setAnyway] = useState(false);
  const duplicate = /already has this customer and PO number/.test(error);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => { setV({ ...v, [k]: e.target.value }); if (k === "client" || k === "po_no") { setError(""); setAnyway(false); } };
  const setItem = (i: number, k: keyof Item, value: string) => setItems(items.map((it, j) => (j === i ? { ...it, [k]: value } : it)));
  const text = (k: string, label: string, extra: { list?: string; placeholder?: string; type?: string; required?: boolean } = {}) => (
    <label className={lab}>{label}{extra.required ? " *" : ""}
      <input className={box} type={extra.type ?? "text"} list={extra.list} placeholder={extra.placeholder} required={extra.required} value={v[k] ?? ""} onChange={set(k)} />
    </label>
  );
  const pick = (k: string, label: string, choices: [string, string][], required = false) => (
    <label className={lab}>{label}{required ? " *" : ""}
      <select className={box} required={required} value={v[k] ?? ""} onChange={set(k)}>
        <option value="">Choose</option>
        {choices.map(([value, shown]) => <option key={value} value={value}>{shown}</option>)}
      </select>
    </label>
  );
  const list = (id: string, values: string[]) => <datalist id={id}>{values.map((x) => <option key={x} value={x} />)}</datalist>;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const body = new FormData();
      const po = file.current?.files?.[0];
      if (po) body.set("file", po);
      body.set("data", JSON.stringify({ ...v, documents: documents.join(", "), tests: tests.join(", "), people_needed: people.join(", "), anyway: anyway ? "true" : "", lines: items }));
      const r = (await (await fetch("/api/orders", { method: "POST", body })).json()) as { ok: boolean; error?: string; no?: string };
      if (!r.ok || !r.no) { setError(r.error ?? "The order could not be saved."); return; }
      // the invoice is attached after the order exists; if that fails, the order stays and the invoice can be added on its page
      const inv = bill.current?.files?.[0];
      let label = `Order ${r.no} saved`;
      if (inv) {
        const extra = new FormData();
        extra.set("file", inv); extra.set("key", r.no); extra.set("kind", "invoice");
        const a = await fetch("/api/orders/attach", { method: "POST", body: extra }).then((x) => x.json() as Promise<{ ok: boolean }>).catch(() => ({ ok: false }));
        if (!a.ok) label = `Order ${r.no} saved, but the invoice was not attached. Add it on this page.`;
      }
      offerUndo({ label });
      router.push(`/orders/${r.no}`);
      router.refresh();
    } catch {
      setError("The order did not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-5">
      {list("of-sales", options.salespeople)}{list("of-client", options.clients)}{list("of-place", options.places)}{list("of-grade", options.grades)}{list("of-transport", options.transporters)}{list("of-lab", options.labs)}

      <Part n={1} title="Client details">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {pick("company", "Company", [["SPF", "Sambhav Pipes & Fittings"], ["SAI", "Sai Steel & Engineering"]], true)}
          {text("salesperson", "Concern person", { list: "of-sales", required: true })}
          {text("client", "Client name", { list: "of-client", required: true })}
          {text("delivery_location", "Delivery location", { list: "of-place" })}
          {text("po_no", "PO no.", { placeholder: "or BY EMAIL, BY PHONE" })}
          {text("order_date", "Order date", { type: "date", required: true })}
          {text("etd", "Estimated delivery", { type: "date" })}
          <label className={lab}>Upload PO (up to 4 MB)<input ref={file} type="file" className={box + " py-1"} accept=".docx,.xlsx,.pdf,image/jpeg,image/png,image/webp" /></label>
          <label className={lab}>Upload invoice, if made (up to 4 MB)<input ref={bill} type="file" className={box + " py-1"} accept=".docx,.xlsx,.pdf,image/jpeg,image/png,image/webp" /></label>
        </div>
      </Part>

      <Part n={2} title="Order entries" note="One box for each grade and size.">
        <div className="space-y-3">
          {items.map((it, i) => (
            <fieldset key={i} className="rounded-md border border-line px-3 py-3">
              <legend className="px-1 text-[0.82rem] font-semibold text-ink">Item {i + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-4">
                <label className={lab}>Grade *<input className={box} list="of-grade" required value={it.grade} onChange={(e) => setItem(i, "grade", e.target.value)} /></label>
                <label className={lab + " sm:col-span-2"}>Size *<input className={box} required placeholder="8MM X 1500 X 6000 - 2NOS" value={it.size} onChange={(e) => setItem(i, "size", e.target.value)} /></label>
                <label className={lab}>Material
                  <select className={box} value={it.material} onChange={(e) => setItem(i, "material", e.target.value)}><option value="">Choose</option><option value="stock">From stock</option><option value="purchase">To purchase</option></select>
                </label>
                <label className={lab}>Quantity *<input className={box} inputMode="decimal" required value={it.qty} onChange={(e) => setItem(i, "qty", e.target.value)} /></label>
                <label className={lab}>Unit *
                  <select className={box} required value={it.unit} onChange={(e) => setItem(i, "unit", e.target.value)}>{UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select>
                </label>
                <label className={lab}>Rate<input className={box} inputMode="decimal" value={it.rate} onChange={(e) => setItem(i, "rate", e.target.value)} /></label>
                <label className={lab}>Plot
                  <select className={box} value={it.plot} onChange={(e) => setItem(i, "plot", e.target.value)}><option value="">Choose</option><option value="D15">D15</option><option value="753">753</option><option value="Other">Other</option></select>
                </label>
                <label className={lab + " sm:col-span-3"}>Other instructions<input className={box} value={it.instructions} onChange={(e) => setItem(i, "instructions", e.target.value)} /></label>
                {items.length > 1 && (
                  <div className="flex items-end justify-end">
                    <button type="button" className="inline-flex items-center gap-1 text-[0.84rem] font-medium text-bad hover:underline" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /> Remove item</button>
                  </div>
                )}
              </div>
            </fieldset>
          ))}
          <button type="button" disabled={items.length >= 60} className="inline-flex items-center gap-2 rounded-md border border-line px-4 py-2 text-[0.9rem] font-semibold text-ink hover:bg-surface disabled:opacity-60"
            onClick={() => { const last = items[items.length - 1]; setItems([...items, { ...blank(), grade: last.grade, unit: last.unit, material: last.material, plot: last.plot }]); }}>
            <Plus className="h-4 w-4" /> Add another item
          </button>
        </div>
      </Part>

      <Part n={3} title="Other details">
        <div className="grid gap-3 sm:grid-cols-2">
          {pick("weighing", "Total weight by", [["Kata", "Kata"], ["Mtc", "Mtc"], ["Section", "Section"]])}
          <Ticks label="Person required" options={options.people} chosen={people} onChange={setPeople} />
          <Ticks label="Documents" options={DOCUMENTS} chosen={documents} onChange={setDocuments} />
        </div>
      </Part>

      <Part n={4} title="Charges and transport" note="Write NA if there is no charge. Transporter and vehicle can also be added later.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {text("packing", "P&F", { placeholder: "NA" })}
          {text("loading", "Loading", { placeholder: "NA or 500 per ton" })}
          {text("freight", "Freight", { placeholder: "NA, EXTRA or INCLUSIVE" })}
          {text("extra_charges", "Extra charges", { placeholder: "NA" })}
          {text("transporter", "Transporter", { list: "of-transport", placeholder: "PENDING" })}
          {text("vehicle_no", "Vehicle no.", { placeholder: "PENDING" })}
          {pick("transport_terms", "Transport terms", TERMS.map((t) => [t, t]))}
        </div>
      </Part>

      <Part n={5} title="Inspection and testing">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Ticks label="Tests (leave empty if none)" options={TESTS} chosen={tests} onChange={setTests} />
          {text("lab", "Lab", { list: "of-lab", placeholder: "NA" })}
          {pick("inspection", "Inspection", [["NO", "NO"], ["YES", "YES"]])}
          {pick("third_party_testing", "Third-party testing", [["NO", "NO"], ["YES", "YES"]])}
          {pick("sample_cutting", "Sample cutting", [["NO", "NO"], ["YES", "YES"]])}
        </div>
      </Part>

      <div className="rounded-lg border border-line bg-card px-4 py-3 sm:px-5">
        {error && <p role="status" className="mb-2 text-[0.9rem] font-medium text-bad">{error}</p>}
        {duplicate && (
          <label className="mb-2 flex items-center gap-2 text-[0.9rem] text-ink">
            <input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} /> It is a different order. Save it anyway.
          </label>
        )}
        <div className="flex justify-end">
          <button type="submit" disabled={busy} className="rounded-md bg-brand px-6 py-2 text-[0.95rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60">{busy ? "Saving…" : "Save order"}</button>
        </div>
      </div>
    </form>
  );
}
