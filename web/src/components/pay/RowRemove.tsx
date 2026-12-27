import { RemoveButton } from "@/components/RemoveButton";

type Row = { app_id: string | null; ref: string; doc_key?: string };
type HideKind = "sales" | "purchase" | "expense" | "gpay" | "petty" | "brokerage" | "receivable" | "payable";

/** The bin on a payments row. A row entered in the app is deleted; a row from the sheet is taken off the screens (it stays in the sheet). */
export function RowRemove({ kind, row, what }: { kind: HideKind; row: Row; what: string }) {
  const label = what.replace(/\|/g, "/").slice(0, 160);
  // on Debtors and Creditors an app entry is only taken off that list; on its own tab it is deleted
  if (row.app_id && kind !== "receivable" && kind !== "payable") {
    return <RemoveButton key={row.app_id} kind="pay_entry" id={row.app_id} icon label={`Remove ${label}`} done={`Removed ${label}`} question={`Remove ${label}? It was entered here, so it is deleted with its file.`} />;
  }
  return <RemoveButton key={row.ref} kind="pay_row" id={`${kind}|${row.ref}|${row.doc_key ?? ""}|${label}`} icon label={`Remove ${label}`} done={`Removed ${label}`}
    question={row.app_id ? `Take ${label} off this list?` : `Remove ${label} from the app? The sheet itself is not changed.`} />;
}
