import "server-only";
import * as mupdf from "mupdf";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { rupeesInWords } from "./rupeesWords";

// The RTGS / NEFT request filled into HDFC Bank's own form (assets/hdfc-rtgs-neft.pdf, a fillable PDF with named boxes).
// The boxes stay editable in the downloaded file, so a last change can still be made in a PDF reader. Signatures and the bank's own boxes stay blank.

export type Remitter = { name: string; account: string; mobile: string; tel: string; email: string; address: string };
export type RtgsPdf = {
  mode: "RTGS" | "NEFT"; time: string; chequeNo: string;
  remitter: Remitter;
  holder: string; benAddress: string; benContact: string; account: string; bank: string; branch: string; ifsc: string;
  acType: "Resident" | "Non Resident" | "FCRA"; purpose: string; amount: number; remarks: string;
  verify: "bank" | "self"; // Option 1: HDFC Bank verifies the beneficiary's account name; Option 2: we have verified it
};

const inr = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A long address over the form's two address lines: the first line is short (it starts after the label). */
function twoLines(s: string, first = 44): [string, string] {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= first) return [t, ""];
  const cut = Math.max(t.lastIndexOf(",", first), t.lastIndexOf(" ", first));
  const at = cut > 10 ? cut + 1 : first;
  return [t.slice(0, at).trim(), t.slice(at).trim()];
}

let template: Buffer | null = null;

export async function rtgsPdf(p: RtgsPdf): Promise<Buffer> {
  template ??= await readFile(join(/* turbopackIgnore: true */ process.cwd(), "assets", "hdfc-rtgs-neft.pdf"));
  const doc = mupdf.Document.openDocument(template, "application/pdf") as mupdf.PDFDocument;
  const [addr1, addr2] = twoLines(p.remitter.address);
  const text: Record<string, string> = {
    "Time": p.time,
    "Cust-Name": p.remitter.name,
    "ACN": p.remitter.account,
    "Chq": p.chequeNo, // the same box name is also on the customer's copy at the bottom: one value fills both
    "Mobile No": p.remitter.mobile,
    "Tel": p.remitter.tel,
    "Address of Remitter Mandatory for Non HDFC Bank Cu": addr1,
    "Textfield-0": addr2,
    "Email": p.remitter.email,
    "ben Name": p.holder,
    "Beneficiary Contact": p.benContact,
    "ben Address": p.benAddress,
    "benacn": p.account,
    "benacn1": p.account,
    "bank": [p.bank, p.branch].filter(Boolean).join(", "),
    "IFSC": p.ifsc,
    "Purpose": p.purpose,
    "t0": inr.format(p.amount),
    "amount": rupeesInWords(p.amount),
    "Remarks": p.remarks,
  };
  const ticks = new Set<string>([
    p.mode,
    p.acType,
    p.verify === "bank" ? "Option 7  HDFC Bank to verify the beneficiary bank" : "Option 2 Beneficiary bank account name is verified",
  ]);
  const size: Record<string, number> = { amount: 9, Remarks: 8 }; // these two boxes are shorter than their default lettering
  for (const w of doc.loadPage(0).getWidgets()) {
    const name = w.getName(), kind = w.getFieldType();
    if (kind === "text" && name in text) {
      if (size[name]) w.setDefaultAppearance("Helv", size[name], [0]);
      w.setTextValue(text[name]);
      w.update();
    } else if (kind === "checkbox" && ticks.has(name) && (w.getValue() === "" || w.getValue() === "Off")) {
      w.toggle();
      w.update();
    }
  }
  return Buffer.from(doc.saveToBuffer("garbage=no").asUint8Array());
}

/** A picture of the filled form, to check it on the screen before downloading. */
export function previewPng(pdf: Buffer): Buffer {
  const doc = mupdf.Document.openDocument(pdf, "application/pdf");
  return Buffer.from(doc.loadPage(0).toPixmap(mupdf.Matrix.scale(1.5, 1.5), mupdf.ColorSpace.DeviceRGB, false, true).asPNG());
}
