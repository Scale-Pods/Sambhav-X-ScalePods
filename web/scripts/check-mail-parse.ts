// Checks the Gmail message reader on made-up messages:  npx tsx scripts/check-mail-parse.ts
import { addresses, parseMail } from "../src/lib/mail/parse";

let bad = 0;
const check = (name: string, ok: boolean) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}`); };
const b = (s: string, enc: BufferEncoding = "utf8") => Buffer.from(s, enc).toString("base64url");

(async () => {
  check("comma inside a quoted name", addresses('"Last, First" <One@Example.com>, two@example.org').join() === "one@example.com,two@example.org");
  const m = await parseMail({
    id: "m1", threadId: "t1", internalDate: "1356998400000",
    payload: { mimeType: "multipart/mixed", headers: [{ name: "From", value: "Box <box@example.com>" }, { name: "To", value: "a@example.org" }, { name: "Subject", value: "Hi\u0000" }, { name: "List-Id", value: "l" }],
      parts: [
        { mimeType: "text/html", headers: [{ name: "Content-Type", value: "text/html; charset=windows-1252" }], body: { data: b("<p>Café</p><p>two</p>", "latin1") } },
        { mimeType: "application/pdf", filename: "quote.pdf", body: { attachmentId: "a1", size: 10 } },
      ] },
  }, "BOX@example.com", async () => "");
  check("sent by the mailbox is out", m.direction === "out");
  check("html body read in its charset", /^Café\s+two$/.test(m.bodyText ?? ""));
  check("NUL removed, date from Gmail", m.subject === "Hi" && m.sentAt.startsWith("2013-01-01"));
  check("attachment and kept header", m.files[0]?.filename === "quote.pdf" && m.headers["list-id"] === "l");
  const big = await parseMail({ id: "m2", threadId: "t2", payload: { mimeType: "text/plain", body: { attachmentId: "z" }, headers: [] } }, "box@example.com", async () => b("large body"));
  check("large body fetched separately", big.bodyText === "large body" && big.direction === "in");
  const q = await parseMail({ id: "m3", threadId: "t3", payload: { mimeType: "text/plain", body: { data: b("Please find our quotation") }, headers: [{ name: "From", value: "box@example.com" }] } }, "box@example.com", async () => "");
  check("our quotation is noted without keeping the text", q.headers["x-quote-hint"] === "1" && !m.headers["x-quote-hint"]);
  process.exit(bad ? 1 : 0);
})();
