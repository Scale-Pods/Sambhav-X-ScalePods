import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { Download, Lock } from "lucide-react";
import { DropBox } from "./DropBox";
import { ReadAgain } from "./ReadAgain";
import { ArchiveOne } from "@/components/archive/Buttons";
import { MoreMenu } from "@/components/archive/MoreMenu";
import { Selection } from "@/components/archive/Selection";
import { ParamSearch } from "@/components/FilterBar";
import { PayTable, type Col } from "@/components/PayList";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui";
import { canDecide, canUploadDocs, currentStaff } from "@/lib/auth";
import { libraryList, type LibraryRow } from "@/lib/library/list";
import { STORES, fileHref, type Store } from "@/lib/library/types";

export const metadata = { title: "Dumping ground · Sambhav Stock" };

type SP = Promise<Record<string, string | undefined>>;

export default function LibraryPage({ searchParams }: { searchParams: SP }) {
  return (
    <>
      <PageHeader title="Dumping ground" help="A file is stored privately and read by the AI. It is not reviewed and makes no order, draft or stock entry; for that, use Documents."
        hint="The document library. Drop mill test certificates and any other file here. The AI reads each one, so you can ask the Digital Brain about it or ask for the file itself." />
      <Suspense fallback={<Card><Skeleton rows={8} /></Card>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const text = (v: unknown) => (typeof v === "string" ? v : Array.isArray(v) ? v.join(", ") : "");
const short = (v: string, n: number) => (v.length > n ? v.slice(0, n) + "…" : v);
const item = (r: LibraryRow) => ({ ref: r.id, label: r.file_name, detail: r.title ?? "" });

async function Body({ searchParams }: { searchParams: SP }) {
  await connection();
  const sp = await searchParams;
  const me = await currentStaff();
  if (!canUploadDocs(me?.role)) return <Card><p className="flex items-center gap-2 px-5 py-10 text-muted"><Lock className="h-4 w-4" /> Your login cannot open the stored files.</p></Card>;
  const store: Store = sp.store === "other" ? "other" : "mtc";
  const search = (sp.q ?? "").trim().slice(0, 80);
  const { rows, total, counts } = await libraryList(store, search);
  const remove = canDecide(me?.role);

  const file: Col<LibraryRow> = { label: "File", nowrap: false, cell: (r) => (
    <>
      <a href={fileHref(r.id)} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline [overflow-wrap:anywhere]">{r.file_name}</a>
      {r.read_status !== "read" && <span className="ml-1.5"><Badge tone="warning">{r.read_status === "failed" ? "not read" : "waiting"}</Badge></span>}
      {r.read_error && <span className="block text-[0.76rem] text-muted">{r.read_error}</span>}
    </>
  ) };
  const added: Col<LibraryRow> = { label: "Added", cell: (r) => <>{r.added}{r.by && <span className="block text-[0.76rem] text-muted">{r.by.split(" ")[0]}</span>}</> };
  const actions: Col<LibraryRow> = { label: "Actions", cell: (r) => (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <a href={fileHref(r.id, true)} className="inline-flex items-center gap-1 whitespace-nowrap text-[0.82rem] font-semibold text-brand hover:underline"><Download className="h-3.5 w-3.5" /> Download</a>
      <ReadAgain id={r.id} label={r.read_status === "read" ? "Read again" : "Read now"} />
      {remove && <ArchiveOne kind="library" item={item(r)} />}
    </span>
  ) };
  const cols: Col<LibraryRow>[] = store === "mtc"
    ? [file,
       { label: "Certificate no.", cell: (r) => text(r.details.certificate_no), nowrap: false },
       { label: "Mill", cell: (r) => text(r.details.mill_name), nowrap: false },
       { label: "Grade", cell: (r) => text(r.details.grade) || text(r.details.specification), nowrap: false },
       { label: "Heat numbers", cell: (r) => <span title={text(r.details.heats)}>{short(text(r.details.heats), 90)}</span>, nowrap: false },
       { label: "Certificate date", cell: (r) => text(r.details.issue_date) },
       added, actions]
    : [file,
       { label: "What it is", nowrap: false, cell: (r) => <><span className="font-medium">{r.title}</span>{r.summary && <span className="block text-[0.8rem] text-muted">{short(r.summary, 220)}</span>}</> },
       { label: "Numbers in it", nowrap: false, cell: (r) => short(text(r.details.numbers), 120) },
       added, actions];

  return (
    <div className="space-y-5">
      <nav className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-line" aria-label="Stores">
        {STORES.map(([key, label]) => (
          <Link key={key} href={key === "mtc" ? "/library" : `/library?store=${key}`} aria-current={key === store ? "page" : undefined}
            className={"border-b-2 px-1 pb-3 text-[0.95rem] font-semibold transition-colors " + (key === store ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink")}>
            {label} <span className="num text-[0.75rem] opacity-70">{counts[key]}</span>
          </Link>
        ))}
        {remove && <MoreMenu items={[["/library/archived", "Archived files"]]} />}
      </nav>
      <DropBox key={store} store={store} />
      <div className="flex flex-wrap items-center gap-3">
        <ParamSearch placeholder={store === "mtc" ? "Heat no, certificate no, grade, mill" : "Name, number or words in the file"} value={search} />
        <Link href="/digital-brain" className="text-[0.86rem] font-semibold text-brand hover:underline">Ask the Digital Brain about these files</Link>
      </div>
      <Card>
        <Selection kind="library" page={remove ? rows.map(item) : []} total={rows.length} noun="files">
          <PayTable cols={cols} rows={rows} pick={remove ? item : undefined} wholeWords late
            empty={search ? "No stored file matches." : "Nothing stored here yet."} />
        </Selection>
        {total > rows.length && <p className="border-t border-line px-5 py-3 text-[0.84rem] text-muted">Showing the newest {rows.length} of {total.toLocaleString("en-IN")}. Search to find older ones.</p>}
      </Card>
    </div>
  );
}
