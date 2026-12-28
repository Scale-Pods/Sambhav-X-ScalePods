// A quotation as data: the screen edits it, the PDF is drawn from it, the mail is written from it, so the three can never disagree.
// Plain code (browser and server). The wording and the lists of terms are the ones the two companies send today (read from quotations 1883, 1801R, 1866 and Sai's 148).

export type Company = "SPF" | "SAI";
export const UNITS = ["KG", "TON", "NOS", "MTR", "SQM", "SET", "FEET", "LOT"] as const;
export type Unit = (typeof UNITS)[number];
/** head: a material heading over the items below it. An item we cannot supply is "regret". was: the rate of the quotation this one revises. */
export type Line = { kind: "item" | "head"; text: string; qty: string; unit: Unit; rate: string; per: Unit; regret: boolean; was: string };
export type Term = { label: string; value: string };
export type Quote = {
  company: Company; no: string; date: string; party: string; address: string; attn: string; email: string; phone: string;
  enquiryDate: string; clientRef: string; lines: Line[]; terms: Term[]; showTotal: boolean;
};
export const MAX_LINES = 150, MAX_TERMS = 16;

export const COMPANY: Record<Company, { name: string; short: string; ref: string }> = {
  SPF: { name: "Sambhav Pipes & Fittings", short: "SPF", ref: "SPF" },
  SAI: { name: "Sai Steel & Engineering", short: "Sai", ref: "SSE" },
};
export const TERMS: Record<Company, Term[]> = {
  SPF: [["Delivery", "Ready Stock."], ["Payment", "100% Against Proforma Invoice."], ["Make", ""], ["MTC", "Will be submitted along with the supply."], ["TPI / LAB Charges", "In Your Account."], ["P & F Charges", "Extra."],
    ["Quantity Tolerance", "(+/-) 5%."], ["GST", "Extra IGST @ 18%."], ["Freight Charges", "Extra At Actual."], ["Validity", "2 Days."]].map(([label, value]) => ({ label, value })),
  SAI: [["TAXES & DUTIES", "Will be charged extra as applicable at the time of billing, at present they are as under:"], ["DELIVERY", "Ready Stock."], ["FREIGHT", "Extra At Actual."], ["MAKE", ""], ["MTC", "MTC WILL BE PROVIDED."], ["GST", "Extra IGST @ 18%."],
    ["P & F CHARGES", "Extra."], ["QUANTITY TOLERANCE", "(+/-) 5%."], ["INSURANCE", "To be arranged by the Client."], ["3RD PARTY INSPECTION", "Charges shall be borne and paid by you."], ["PAYMENT TERMS", "100% Against Proforma Invoice."], ["VALIDITY", "Our offer is valid for 2 days from the date hereof."]].map(([label, value]) => ({ label, value })),
};
/** Ready answers offered under a term's box; anything else can be typed. */
export const CHOICES: [RegExp, string[]][] = [
  [/deliver/i, ["Ready Stock.", "Within 1 Week.", "Within 2 Weeks.", "Within 4 - 8 Week."]],
  [/payment/i, ["100% Against Proforma Invoice.", "30 Days.", "45 Days.", "60 Days."]],
  [/^(i\.?g\.?s\.?t|gst)/i, ["Extra IGST @ 18%.", "Extra CGST @ 9% + SGST @ 9%."]],
  [/freight/i, ["Extra At Actual.", "To Pay basis.", "Included, up to your works."]],
  [/p\s*&\s*f/i, ["Extra.", "Nil.", "Included."]],
  [/valid/i, ["2 Days.", "7 Days.", "15 Days."]],
  [/tpi|inspection/i, ["In Your Account.", "Not applicable."]],
  [/make/i, ["Evonith.", "JSW.", "SAIL.", "Jindal."]],
];

// ---------------------------------------------------------------- numbers
export const num = (s: string): number | null => { const t = String(s ?? "").replace(/[,\s₹]/g, ""); return /^\d{1,9}(\.\d{1,4})?$/.test(t) ? Number(t) : null; };
/** The amount of a line: only when the rate is per the unit the quantity is in (5 nos at a rate per kg has no amount until the weight is known). */
export function amountOf(l: Line): number | null {
  if (l.kind !== "item" || l.regret || l.unit !== l.per) return null;
  const q = num(l.qty), r = num(l.rate);
  return q === null || r === null ? null : Math.round(q * r * 100) / 100;
}
export const totalOf = (lines: Line[]) => Math.round(lines.reduce((a, l) => a + (amountOf(l) ?? 0), 0) * 100) / 100;
/** Every offered item has an amount, so a total means something. */
export const totalIsWhole = (lines: Line[]) => { const items = lines.filter((l) => l.kind === "item" && !l.regret); return items.length > 0 && items.every((l) => amountOf(l) !== null); };
export const money = (n: number) => new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
export const qtyText = (s: string) => { const n = num(s); return n === null ? s.trim() : new Intl.NumberFormat("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 3 }).format(n); };
export const PLURAL: Record<Unit, string> = { KG: "KGS", TON: "TONS", NOS: "NOS", MTR: "MTR", SQM: "SQ.M", SET: "SETS", FEET: "FEET", LOT: "LOT" };
export const PER: Record<Unit, string> = { KG: "PER KG", TON: "PER TON", NOS: "PER NO", MTR: "PER MTR", SQM: "PER SQM", SET: "PER SET", FEET: "PER FEET", LOT: "PER LOT" };
export function unitOf(s: string): Unit | null {
  const t = s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^(KG|KGS|KILOGRAMS?)$/.test(t)) return "KG";
  if (/^(MT|MTS|TON|TONS|TONNE|TONNES|TO|METRICTONS?|TNE)$/.test(t)) return "TON";
  if (/^(NO|NOS|PCS|PC|PIECES?|EA|EACH|NUMBERS?|QTYNOS|SHEETS?|PLATES?)$/.test(t)) return "NOS";
  if (/^(MTR|MTRS|M|METERS?|METRES?|RMT|RM)$/.test(t)) return "MTR";
  if (/^(SQM|SQMT|SQMTR|M2|SM|SQUAREMETERS?)$/.test(t)) return "SQM";
  if (/^(SET|SETS)$/.test(t)) return "SET";
  if (/^(FT|FEET|FOOT)$/.test(t)) return "FEET";
  return /^(LOT|LOTS|LS|JOB)$/.test(t) ? "LOT" : null;
}
export const item = (text = "", o: Partial<Line> = {}): Line => ({ kind: "item", text, qty: "", unit: "KG", rate: "", per: o.unit ?? "KG", regret: false, was: "", ...o });
export const head = (text = ""): Line => ({ kind: "head", text, qty: "", unit: "KG", rate: "", per: "KG", regret: false, was: "" });

/** The material heading each line stands under, and its number as the PDF prints it (A, B for headings; 1, 2, 3 for items). */
export function placed(lines: Line[]): { heading: string; no: string }[] {
  const out: { heading: string; no: string }[] = [];
  let heading = "", n = 0, a = 0;
  for (const l of lines) {
    if (l.kind === "head") { heading = l.text.trim(); out.push({ heading, no: String.fromCharCode(65 + (a++ % 26)) }); } else out.push({ heading, no: String(++n) });
  }
  return out;
}

// ---------------------------------------------------------------- the quotation's own number: 1217, then 1217R, 1217R1, 1217R2 for its revisions. Never made up here.
export const cleanNo = (s: string) => s.toUpperCase().replace(/\s+/g, "");
export const goodNo = (s: string) => /^\d{1,5}(R\d{0,2})?$/.test(cleanNo(s));
export const baseNo = (s: string) => cleanNo(s).replace(/R\d*$/, "");
export function nextRevision(no: string): string {
  const m = /^(\d+)(?:R(\d*))?$/.exec(cleanNo(no));
  if (!m) return no;
  return m[2] === undefined ? `${m[1]}R` : `${m[1]}R${Number(m[2] || 0) + 1}`;
}
/** The financial year of a date (April to March): 2026-27. */
export function yearOf(iso: string): string { const y = Number(iso.slice(0, 4)), s = Number(iso.slice(5, 7)) >= 4 ? y : y - 1; return `${s}-${String((s + 1) % 100).padStart(2, "0")}`; }
export const refOf = (q: Pick<Quote, "company" | "no" | "date">) => `${COMPANY[q.company].ref}/${cleanNo(q.no)}/${yearOf(q.date)}`;
export const dmy = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
/** The number at the front of a mail's subject: "QUOTATION NO - 1376- Re: ..." (the space before the dash is not always there). */
export const noInSubject = (s: string) => { const m = /QUOTATION\s*NO\.?\s*-?\s*(\d{1,5}\s*(?:R\d{0,2})?)\b/i.exec(s); return m ? cleanNo(m[1]) : null; };
export const fileName = (q: Pick<Quote, "no" | "party">) => `${cleanNo(q.no)} - ${q.party.toUpperCase().replace(/^M\/S\.?\s*/, "").replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").replace(/[ .,]+$/, "").trim() || "QUOTATION"}.pdf`;
export function subjectOf(no: string, original: string): string {
  let s = original.trim();
  for (let i = 0; i < 6; i++) { const t = s.replace(/^\s*re\s*:\s*/i, "").replace(/^\s*QUOTATION\s*NO\.?\s*-?\s*\d{1,5}\s*(?:R\d{0,2})?\s*-?\s*/i, "").trim(); if (t === s) break; s = t; }
  return `QUOTATION NO - ${cleanNo(no)}${s && s !== "(no subject)" ? ` - Re: ${s}` : ""}`;
}

// ---------------------------------------------------------------- the covering mail, as each company sends it
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const COVER: Record<Company, string[]> = {
  SPF: ["Dear Sir,", "Thank you for your inquiry. We are pleased to provide you with the attached quotation.", "We hope you will find our offer highly competitive & would be good enough to place your valuable order on us.", "If you require any further clarification, please feel free to contact us.", "Thank you for considering our offer."],
  SAI: ["Dear Sir,", "Thanks for your inquiry, Please find attached QUOTATION for the same.", "In case of any query please feel free to contact us."],
};
const SIGN: Record<Company, string> = {
  SPF: `Regards,<br>Mukesh Jain | Partner | +919920906068<br><br><b>M/s. SAMBHAV PIPES &amp; FITTINGS</b><br>(An ISO 9001:2015 Certified Company)<br>902, 9th Floor, Prasad Chambers, Opera House,<br>Charni Road (E), Mumbai-400 004, Maharashtra.<br>Tel (D) : +91 22 6749 6061<br>URL : www.sambhavpipes.com<br><br>Authorized Dealer &amp; Stockist of Plates : <b>SA 387 GR 5, 9, 11, 12, 22, 91, 16MO3,</b> SA516 GR 60/70, E350 BR/C, S355J2+N, SA 537 CL 1 &amp; CL2, <b>S690QL, SAILHARD, ROCKSTAR 400/500</b> &amp; A36.`,
  SAI: `Thanks &amp; Regards,<br>Harshil Jain<br>+91 7506020637<br><br><b>M/s. Sai Steel &amp; Engineering Company</b><br>(An ISO 9001:2008 Certified Company)<br>Office No 9, Ratan House Opp Central Cinema<br>Raja Ram Mohan Roy Rd Girgoan Mumbai 400004<br>Email: saisteelengg@gmail.com | Web: www.saisteel.co.in<br>GSTIN NO.: 27ADLFS6197C1ZN`,
};
export const coverHtml = (c: Company) => `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1a2530">${COVER[c].map((p) => `<p style="margin:0 0 12px">${esc(p)}</p>`).join("")}<p style="margin:16px 0 0">${SIGN[c]}</p></div>`;

// ---------------------------------------------------------------- what is still missing before it can go to a customer
export function problems(q: Quote): string[] {
  const out: string[] = [];
  if (!goodNo(q.no)) out.push(q.no.trim() ? "The quotation number should look like 1884, 1884R or 1884R1" : "Write the quotation number");
  if (!q.party.trim()) out.push("Write the customer's name");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date)) out.push("Choose the date");
  const items = q.lines.filter((l) => l.kind === "item");
  if (items.length === 0) out.push("Add at least one item");
  items.forEach((l, i) => {
    if (!l.text.trim()) out.push(`Item ${i + 1}: write the description`);
    if (!l.regret && !(num(l.rate) ?? 0)) out.push(`Item ${i + 1}: write the rate, or mark it as regret`);
    if (l.qty.trim() && num(l.qty) === null) out.push(`Item ${i + 1}: the quantity must be a number`);
  });
  return out;
}

const text = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0009\u000b-\u001f]/g, " ").trim().slice(0, n) : "");
const line1 = (v: unknown, n: number) => text(v, n).replace(/\s+/g, " ");
/** Whatever came from a browser, put into shape: nothing is trusted, nothing is longer than the page can hold. */
export function cleanQuote(v: unknown): Quote {
  const b = (v ?? {}) as Record<string, unknown>;
  const company: Company = b.company === "SAI" ? "SAI" : "SPF";
  const unit = (x: unknown): Unit => (UNITS.includes(x as Unit) ? (x as Unit) : "KG");
  const day = (x: unknown) => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : "");
  return {
    company, no: cleanNo(line1(b.no, 12)), date: day(b.date), party: line1(b.party, 120), address: text(b.address, 400).split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 5).join("\n"),
    attn: line1(b.attn, 80), email: line1(b.email, 160), phone: line1(b.phone, 60), enquiryDate: day(b.enquiryDate), clientRef: line1(b.clientRef, 120), showTotal: b.showTotal !== false,
    lines: (Array.isArray(b.lines) ? b.lines : []).slice(0, MAX_LINES).map((x) => {
      const l = (x ?? {}) as Record<string, unknown>, isHead = l.kind === "head", u = unit(l.unit);
      return { kind: isHead ? "head" as const : "item" as const, text: line1(l.text, 300), qty: isHead ? "" : line1(l.qty, 16), unit: u, rate: isHead ? "" : line1(l.rate, 16), per: isHead ? u : unit(l.per), regret: !isHead && l.regret === true, was: isHead ? "" : line1(l.was, 16) };
    }).filter((l) => l.text || l.qty || l.rate),
    terms: (Array.isArray(b.terms) ? b.terms : []).slice(0, MAX_TERMS).map((x) => { const t = (x ?? {}) as Record<string, unknown>; return { label: line1(t.label, 40), value: line1(t.value, 200) }; }).filter((t) => t.label && t.value),
  };
}
