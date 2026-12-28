import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { FilePen, FileText, Mail } from "lucide-react";
import { Badge, Card, Skeleton } from "@/components/ui";
import { canUploadDocs, currentStaff } from "@/lib/auth";
import { PAGE, madeQuotes, type ListRow } from "@/lib/quote/data";
import { COMPANY, money } from "@/lib/quote/model";
import { QuoteTabs } from "../QuoteTabs";
import { AsideButton, ResultPicker } from "./Buttons";

export const metadata = { title: "Quotations made in the app · Sambhav Stock" };
type SP = Promise<Record<string, string | undefined>>;
const SHOW: [string, string][] = [["all", "All"], ["draft", "Not sent yet"], ["open", "Sent, no result"], ["won", "Won"], ["lost", "Lost or no reply"], ["aside", "Set aside"]];

export default function MadePage({ searchParams }: { searchParams: SP }) {
  return <><QuoteTabs on="made" /><Suspense fallback={<Card><Skeleton rows={10} /></Card>}><Body searchParams={searchParams} /></Suspense></>;
}

function State({ r }: { r: ListRow }) {
  if (r.status === "withdrawn") return <Badge>Set aside</Badge>;
  if (r.stage !== "sent") return <Badge tone="warning">{r.stage === "in_mail" ? "In a draft mail" : "Not sent yet"}</Badge>;
  if (r.status === "won") return <Badge tone="ok">Won</Badge>;
  if (r.status === "lost") return <Badge tone="error">{r.reason ? `Lost: ${r.reason.toLowerCase()}` : "Lost"}</Badge>;
  if (r.status === "no_reply") return <Badge>No reply</Badge>;
  if (r.status === "revised") return <Badge>Revised</Badge>;
  return <Badge tone="info">{r.days ? `Sent ${r.days} day${r.days === 1 ? "" : "s"} ago` : "Sent today"}</Badge>;
}

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams, show = SHOW.some(([k]) => k === sp.show) ? sp.show! : "all", text = (sp.q ?? "").trim(), page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const [me, d] = await Promise.all([currentStaff().catch(() => null), madeQuotes({ q: text, show, page }).catch(() => null)]);
  const may = canUploadDocs(me?.role);
  const href = (o: Record<string, string>) => { const u = new URLSearchParams(Object.entries({ q: text, show: show === "all" ? "" : show, ...o }).filter(([, v]) => v)); return `/mail/quotations/made${u.size ? `?${u}` : ""}`; };
  const link = "inline-flex items-center gap-1 text-[0.84rem] font-medium text-brand hover:underline";
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {SHOW.map(([k, t]) => <Link key={k} href={href({ show: k === "all" ? "" : k })} aria-current={show === k ? "true" : undefined} className={"rounded-full border px-3 py-1 text-[0.84rem] font-medium " + (show === k ? "border-brand bg-brand-soft text-brand" : "border-line text-muted hover:text-ink")}>{t}</Link>)}
        <form action="/mail/quotations/made" className="ml-auto w-full sm:w-72">{show !== "all" && <input type="hidden" name="show" value={show} />}<input name="q" defaultValue={text} placeholder="Number, customer or size" aria-label="Search quotations" className="w-full rounded-full border border-line bg-field px-3.5 py-1.5 text-[0.9rem]" /></form>
      </div>
      <Card>
        {!d ? <p className="px-5 py-10 text-center text-muted">The quotations could not be read just now. Please try again.</p>
          : d.rows.length === 0 ? <p className="px-5 py-12 text-center text-muted">{text || show !== "all" ? "Nothing matches." : "No quotation has been made in the app yet. Open an enquiry in Mailbox and press “Quotation”, or press “Make a quotation” above."}</p>
          : <ul className="divide-y divide-line">{d.rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-3">
              <div className="min-w-0 flex-1 basis-72">
                <p className="flex flex-wrap items-baseline gap-x-2"><Link href={`/mail/quotations/make?id=${r.id}`} className="font-semibold text-brand hover:underline">{r.no}</Link><span className="font-medium">{r.party}</span><span className="text-[0.8rem] text-muted">{COMPANY[r.company].short}</span></p>
                <p className="truncate text-[0.82rem] text-muted">{r.day}{r.by && ` · by ${r.by}`} · {r.items} item{r.items === 1 ? "" : "s"}{r.what && `: ${r.what}`}</p>
              </div>
              <span className="w-36 text-right font-medium tabular-nums">{r.total ? `₹${money(r.total)}` : <span className="text-muted">No total</span>}</span>
              <span className="w-40"><State r={r} /></span>
              <span className="flex flex-wrap items-center gap-3">
                <a href={`/api/mail/quotation/pdf?id=${r.id}`} target="_blank" rel="noreferrer" className={link}><FileText className="h-4 w-4" />PDF</a>
                {r.mailbox && r.thread && <Link href={`/mail/mailbox?${new URLSearchParams({ mb: r.mailbox, t: r.thread })}`} className={link}><Mail className="h-4 w-4" />Mail</Link>}
                {may && r.stage === "sent" && r.status !== "revised" && <Link href={`/mail/quotations/make?rev=${r.id}`} className={link}><FilePen className="h-4 w-4" />Revise</Link>}
                {may && r.stage !== "draft" && !["withdrawn", "revised"].includes(r.status) && <ResultPicker id={r.id} status={r.status} />}
                {may && r.stage !== "sent" && <AsideButton id={r.id} aside={r.status === "withdrawn"} />}
              </span>
            </li>))}</ul>}
      </Card>
      {d && d.pages > 1 && <p className="mt-3 flex items-center justify-center gap-4 text-[0.88rem] text-muted">{page > 1 && <Link className={link} href={href({ page: String(page - 1) })}>Newer</Link>}{(page - 1) * PAGE + 1}–{Math.min(d.total, page * PAGE)} of {d.total}{page < d.pages && <Link className={link} href={href({ page: String(page + 1) })}>Older</Link>}</p>}
    </>
  );
}
