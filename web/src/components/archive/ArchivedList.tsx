import Link from "next/link";
import { connection } from "next/server";
import { Lock } from "lucide-react";
import { RestoreOne } from "./Buttons";
import { Selection } from "./Selection";
import { ParamSearch } from "@/components/FilterBar";
import { ListFooter, PayTable, linker, type Col } from "@/components/PayList";
import { Card } from "@/components/ui";
import { ARCHIVE_PAGE, archivedRows, type ArchivedRow } from "@/lib/archive/list";
import { KIND_NAMES, orderHref, type Section } from "@/lib/archive/types";
import { canDecide, currentStaff } from "@/lib/auth";
import { fileHref } from "@/lib/library/types";

/** What has been archived in one section, with Restore for one row or many. */
export async function ArchivedList({ section, base, title, searchParams }: { section: Section; base: string; title: string; searchParams: Promise<Record<string, string | undefined>> }) {
  await connection();
  const sp = await searchParams;
  const me = await currentStaff();
  if (!canDecide(me?.role)) {
    return <Card><p className="flex items-center gap-2 px-5 py-10 text-muted"><Lock className="h-4 w-4" /> Archived items are open to the owner, administrators and approvers.</p></Card>;
  }
  const search = (sp.q ?? "").trim().slice(0, 80);
  const d = await archivedRows(section, search, Math.max(1, Number(sp.page) || 1));
  const link = linker(base, sp);
  const href = (r: ArchivedRow) => (r.kind === "order" ? orderHref(r.row_key.split("|")[0], r.row_key) : r.kind === "library" ? fileHref(r.row_key) : null);
  const cols: Col<ArchivedRow>[] = [
    { label: "What", cell: (r) => { const to = href(r); return to ? <Link href={to} className="font-semibold text-brand hover:underline">{r.label}</Link> : <span className="font-semibold">{r.label}</span>; }, nowrap: false },
    { label: "Details", cell: (r) => r.detail, nowrap: false },
    { label: "Kind", cell: (r) => KIND_NAMES[r.kind] },
    { label: "Archived by", cell: (r) => r.by },
    { label: "On", cell: (r) => r.at },
    { label: "Actions", cell: (r) => <RestoreOne id={r.id} what={r.label ?? ""} /> },
  ];
  const pick = (r: ArchivedRow) => ({ ref: r.id, label: r.label ?? "" });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <ParamSearch placeholder="Search what was archived" value={search} />
        <p className="text-[0.84rem] text-muted">Nothing here is deleted. Restore puts it back where it was.</p>
      </div>
      <Card title={title}>
        <Selection kind="restore" page={d.rows.map(pick)} total={d.total} list={`archived-${section}`} noun="items">
          <PayTable cols={cols} rows={d.rows} pick={pick} empty={search ? "Nothing archived matches." : "Nothing has been archived."} wholeWords />
        </Selection>
        <ListFooter total={d.total} page={d.page} pages={d.pages} size={ARCHIVE_PAGE} hrefFor={(n) => link({ page: n })} format={(v) => String(v)} />
      </Card>
    </div>
  );
}
