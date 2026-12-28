"""Live backup of the app's data into ONE Google Sheet (read-only for people; written only by this script).

  python tools/sync/sheets_backup.py            write every tab whose data changed since the last run
  python tools/sync/sheets_backup.py --force    rewrite every tab
  python tools/sync/sheets_backup.py --only "Stock - plates"

What it copies is what the app shows: the stock ledger and plates, the sheet-based views (purchases, sales, payments, orders, leads,
quotations), the Tally copy and the "needs review" list. The original sheets are never touched. Each tab is cleared and rewritten in
place, so the link and any filter views people made on it keep working. A tab is skipped when its data is identical to the last run
(a hash kept in a hidden "_state" tab), which keeps the Sheet's version history short.

Needs: DATABASE_URL, GOOGLE_SERVICE_ACCOUNT_JSON (or secrets/google-service-account.json), BACKUP_SPREADSHEET_ID.
The Sheet must be shared with the service account as Editor. Progress is recorded in sheets_backup_targets / sheets_write_log.
"""
from __future__ import annotations

import argparse
import datetime as dt
import decimal
import hashlib
import json
import os
import sys
import time
import uuid
from pathlib import Path

import psycopg
from google.oauth2 import service_account
from googleapiclient.discovery import build

ROOT = Path(__file__).resolve().parents[2]
SCOPES = ["https://www.googleapis.com/auth/spreadsheets"]
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
MAX_CELL_CHARS = 49000          # Google allows 50,000 characters in a cell
CHUNK_CELLS = 120_000           # cells per write request (keeps a request well under Google's size limit)
PAUSE = 1.1                     # seconds between write requests (Google allows 60 a minute)

# the two stock tabs show names (book, entity, grade) first and keep the internal ids at the end, so they read like the sheets they replace
PLATES_SQL = """
select l.lot_no as "Plate / lot no", sb.code as "Book", e.code as "Entity", g.code as "Grade", l.grade_raw as "Grade as written",
       l.thickness_mm as "Thickness (mm)", l.width_mm as "Width (mm)", l.length_mm as "Length (mm)",
       l.heat_no as "Heat no", l.plate_no as "Plate no", l.tc_no as "TC no", l.origin as "Origin", l.receipt_date as "Received on",
       l.pieces_received as "Pieces received", l.invoice_weight_kg as "Invoice weight (kg)", l.theoretical_weight_kg as "Theoretical weight (kg)",
       l.weighbridge_weight_kg as "Weighbridge weight (kg)", l.balance_kg as "Balance (kg)", l.balance_pieces as "Balance (pieces)",
       l.current_status as "Status", l.status_reason as "Status reason", l.remarks as "Remarks", l.identity_status as "Identity",
       l.match_key as "Match key", pl.lot_no as "Parent lot (offcut of)", l.created_at as "Added to the app", l.id as "Internal id"
from public.v_lots_current l
left join public.stock_books sb on sb.id = l.stock_book_id
left join public.entities e on e.id = l.entity_id
left join public.grades g on g.id = l.grade_id
left join public.lots pl on pl.id = l.parent_lot_id
order by sb.code, l.lot_no, l.id
"""
MOVES_SQL = """
select m.seq as "Seq", m.movement_date as "Date", m.movement_type as "Type", l.lot_no as "Plate / lot no", sb.code as "Book", g.code as "Grade",
       m.pieces as "Pieces", m.weight_kg as "Weight (kg)", m.note as "Note", m.created_at as "Recorded",
       case when m.by_hand then 'by hand' end as "Typed in", s.full_name as "Added by", m.id as "Internal id"
from public.stock_movements m
left join public.staff s on s.id = m.created_by
left join public.lots l on l.id = m.lot_id
left join public.stock_books sb on sb.id = l.stock_book_id
left join public.grades g on g.id = l.grade_id
order by m.seq
"""

# (tab name, where it comes from, SQL). Order here is the order of the tabs.
TABS: list[tuple[str, str, str]] = [
    ("Stock - plates", "every plate and offcut, with its current balance", PLATES_SQL),
    ("Stock - summary", "stock by grade and thickness", "select * from public.v_stock_summary"),
    ("Stock - movements", "the stock ledger: every purchase, sale and adjustment", MOVES_SQL),
    ("Mill receipts", "material received from the mills (read from mill mail)", "select * from public.mill_receipts"),
    ("Purchase invoices", "purchase invoices (Payment Better sheets)", "select * from public.v_purchase_invoices_live"),
    ("Sales invoices", "sales invoices (Payment Better sheets)", "select * from public.v_sales_invoices_live"),
    ("Receivables", "customers who owe us", "select * from public.v_receivables_live"),
    ("Payables", "suppliers we owe", "select * from public.v_payables_live"),
    ("Payments summary", "payments by month", "select * from public.v_pay_summary_live"),
    ("GPay payments", "GPay payments", "select * from public.v_gpay_payments_live"),
    ("Expenses", "expenses", "select * from public.v_expenses_live"),
    ("Petty expenses", "petty cash expenses", "select * from public.v_petty_expenses_live"),
    ("Brokerage", "brokerage entries", "select * from public.v_brokerage_live"),
    ("Tally - parties", "customers and suppliers read from Tally", "select * from public.tally_ledgers"),
    ("Tally - outstanding bills", "open bills read from Tally", "select * from public.tally_outstanding_bills"),
    ("Orders", "customer orders", "select * from public.v_orders_live"),
    ("Order lines", "one row per order line", "select * from public.v_order_lines_live"),
    ("Vehicle register", "vehicle weights", "select * from public.v_vehicle_register_live"),
    ("Leads", "IndiaMART and other leads", "select * from public.v_leads_live"),
    ("Quotations", "quotations sent", "select * from public.v_quotations_live"),
    ("Mail clients", "clients found in the mail tracker", "select * from public.v_mail_clients_live"),
    ("Physical count", "plates counted in the yard", "select * from public.count_lines"),
    ("Payment reminders", "reminders sent for unpaid invoices", "select * from public.payment_reminders"),
    ("Needs review", "items the sheets could not settle", "select * from public.exceptions"),
    ("Added in the app", "invoices, bills and payments entered in the app, not in any sheet",
     "select kind, entity, doc_no, doc_date, party, amount, credit_days, tds, category, person, salesperson, po_no, broker, purchased_for, note, file_name, created_at from public.pay_entries order by created_at"),
    ("Marked in the app", "money marked received or paid in the app", "select side, entity, party, invoice_no, amount, paid_on, created_at from public.pay_payments order by created_at"),
    ("Payment sheet changes", "cells of the payment sheet changed in the app", "select e.side, e.party, e.invoice_no, e.field, e.value, e.base as in_the_sheet, s.full_name as changed_by, e.changed_at from public.pay_edits e left join public.staff s on s.id = e.changed_by order by e.changed_at"),
    ("Paid and taken off", "invoices no longer on the Payment Better sheets: paid, or put back on Pending in the app",
     "select side, entity, party, invoice_no, invoice_date, amount, received, pending as pending_when_taken_off, left_at, kept_at as put_back_at, origin from public.pay_rows order by left_at"),
    ("Orders added in the app", "customer orders typed into the app, one row per item",
     "select o.order_no, o.company, o.order_date, o.client, o.salesperson, o.po_no, o.delivery_location, o.etd, l.sr_no, l.grade, l.size, l.qty, l.unit, l.rate, l.material, l.plot, l.instructions, l.done as sent, o.transporter, o.vehicle_no, o.transport_terms, o.documents, o.people_needed, o.weighing, o.packing, o.loading, o.freight, o.extra_charges, o.tests, o.lab, o.inspection, o.third_party_testing, o.sample_cutting, o.file_name, o.created_at from public.app_orders o join public.app_order_lines l on l.order_id = o.id order by o.seq, l.sr_no"),
    ("Order files", "POs, invoices and dispatch screenshots attached to orders in the app", "select order_no, kind, file_name, created_at from public.order_files order by created_at"),
    ("Order status by hand", "orders whose status was chosen in the app", "select h.order_no, h.status, s.full_name as set_by, h.set_at from public.order_hand_status h left join public.staff s on s.id = h.set_by order by h.set_at"),
    ("Staff access", "who can see what, as set on the Staff and access page", "select full_name, role::text, active, auth_user_id is not null as has_login, array_to_string(sections, ', ') as sections, email from public.staff order by full_name"),
    ("Market areas", "states and towns given to staff", "select s.full_name, a.state, a.city, a.created_at from public.market_staff_areas a join public.staff s on s.id = a.staff_id order by s.full_name, a.state"),
    ("Dispatch details", "dispatch details typed into the app", "select order_no, dispatch_date, vehicle_no, transporter, lr_no, note, created_at from public.order_dispatches order by created_at"),
    ("Dumping ground", "mill test certificates and other files kept in the app, with what the AI read", "select store, file_name, title, summary, read_status, uploaded_at from public.library_files order by uploaded_at"),
    ("Archived in the app", "what has been taken off the screens, and can be restored",
     "select kind, label, detail, created_at from public.pay_hidden order by created_at"),
    ("Mill invoices", "the mill's invoices entered in the app", "select po_no, invoice_no, invoice_date, vehicle_no, total_kg, file_name, uploaded_at from public.mill_invoices order by uploaded_at"),
]
README = "README"
STATE = "_state"


def db_url() -> str:
    if os.environ.get("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    for base in (ROOT / "web" / ".env.local", ROOT / ".env.local"):
        if base.exists():
            for line in base.read_text(encoding="utf-8").splitlines():
                if line.startswith("DATABASE_URL="):
                    return line.split("=", 1)[1].strip().strip('"')
    sys.exit("DATABASE_URL missing")


def sheets_api():
    raw = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON")
    if raw:
        creds = service_account.Credentials.from_service_account_info(json.loads(raw), scopes=SCOPES)
    else:
        creds = service_account.Credentials.from_service_account_file(str(ROOT / "secrets" / "google-service-account.json"), scopes=SCOPES)
    return build("sheets", "v4", credentials=creds, cache_discovery=False).spreadsheets()


def cell(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, decimal.Decimal):
        f = float(v)
        return int(f) if f.is_integer() and abs(f) < 1e15 else f
    if isinstance(v, (int, float)):
        return v
    if isinstance(v, dt.datetime):
        return (v.astimezone(IST) if v.tzinfo else v).strftime("%Y-%m-%d %H:%M")
    if isinstance(v, dt.date):
        return v.isoformat()
    if isinstance(v, (dict, list)):
        v = json.dumps(v, ensure_ascii=False, default=str)
    s = str(v) if not isinstance(v, uuid.UUID) else str(v)
    return s if len(s) <= MAX_CELL_CHARS else s[:MAX_CELL_CHARS] + " …"


def fetch(cur, sql: str) -> tuple[list[str], list[list]]:
    cur.execute(sql)
    head = [d.name for d in cur.description]
    return head, [[cell(v) for v in r] for r in cur.fetchall()]


def digest(head, rows) -> str:
    return hashlib.sha1(json.dumps([head, rows], ensure_ascii=False, default=str).encode("utf-8")).hexdigest()


def col_letter(n: int) -> str:
    s = ""
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


class Book:
    def __init__(self, api, sid: str):
        self.api, self.sid = api, sid
        self.last_write = 0.0
        self.refresh()

    def refresh(self):
        meta = self.api.get(spreadsheetId=self.sid, fields="sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))").execute(num_retries=5)
        self.tabs = {s["properties"]["title"]: s["properties"] for s in meta["sheets"]}

    def _pace(self):
        wait = PAUSE - (time.time() - self.last_write)
        if wait > 0:
            time.sleep(wait)
        self.last_write = time.time()

    def batch(self, requests: list[dict]):
        if requests:
            self._pace()
            self.api.batchUpdate(spreadsheetId=self.sid, body={"requests": requests}).execute(num_retries=5)

    def ensure_tab(self, title: str, rows: int, cols: int, hidden: bool = False, plain: bool = False) -> int:
        """Make sure the tab exists and its grid is big enough. New data tabs get a frozen bold header, a filter and an edit warning."""
        rows, cols = max(rows, 2), max(cols, 1)
        p = self.tabs.get(title)
        if p is None:
            self.batch([{"addSheet": {"properties": {"title": title, "hidden": hidden, "gridProperties": {"rowCount": rows, "columnCount": cols, "frozenRowCount": 0 if plain else 1}}}}])
            self.refresh()
            sid = self.tabs[title]["sheetId"]
            if not plain:
                self.batch([
                    {"repeatCell": {"range": {"sheetId": sid, "startRowIndex": 0, "endRowIndex": 1},
                                    "cell": {"userEnteredFormat": {"textFormat": {"bold": True}, "backgroundColor": {"red": 0.92, "green": 0.93, "blue": 0.95}}},
                                    "fields": "userEnteredFormat(textFormat,backgroundColor)"}},
                    {"setBasicFilter": {"filter": {"range": {"sheetId": sid}}}},
                ])
            if not hidden:
                self.batch([{"addProtectedRange": {"protectedRange": {"range": {"sheetId": sid}, "warningOnly": True,
                                                                      "description": "Written by the app. Changes made here are overwritten."}}}])
            return sid
        g = p["gridProperties"]
        if g["rowCount"] < rows or g["columnCount"] < cols:
            self.batch([{"updateSheetProperties": {"properties": {"sheetId": p["sheetId"], "gridProperties": {"rowCount": max(g["rowCount"], rows), "columnCount": max(g["columnCount"], cols)}},
                                                   "fields": "gridProperties(rowCount,columnCount)"}}])
            self.refresh()
        return p["sheetId"]

    def write(self, title: str, data: list[list], plain: bool = False):
        """data includes the header row (or, for a plain tab, whatever rows are wanted)."""
        cols = max((len(r) for r in data), default=1)
        self.ensure_tab(title, len(data) + 20, cols, plain=plain)
        rng = f"'{title}'"
        self._pace()
        self.api.values().clear(spreadsheetId=self.sid, range=rng, body={}).execute(num_retries=5)
        step = max(1, CHUNK_CELLS // max(cols, 1))
        for i in range(0, len(data), step):
            part = data[i:i + step]
            self._pace()
            self.api.values().update(spreadsheetId=self.sid, range=f"{rng}!A{i + 1}:{col_letter(cols)}{i + len(part)}",
                                     valueInputOption="RAW", body={"values": part}).execute(num_retries=5)

    def read_state(self) -> dict[str, str]:
        if STATE not in self.tabs:
            return {}
        r = self.api.values().get(spreadsheetId=self.sid, range=f"'{STATE}'!A:B").execute(num_retries=5)
        return {row[0]: row[1] for row in r.get("values", [])[1:] if len(row) >= 2}


def log(cur, conn, sid: str, name: str, status: str, n: int | None, err: str | None, wrote: bool):
    cur.execute("select id from public.sheets_backup_targets where spreadsheet_id=%s and tab_name=%s", (sid, name))
    r = cur.fetchone()
    if r:
        tid = r[0]
    else:
        cur.execute("insert into public.sheets_backup_targets (name, spreadsheet_id, tab_name) values (%s,%s,%s) returning id", (name, sid, name))
        tid = cur.fetchone()[0]
    if wrote:
        cur.execute("update public.sheets_backup_targets set last_written_at=now() where id=%s", (tid,))
    cur.execute("insert into public.sheets_write_log (target_id, status, rows_written, error) values (%s,%s,%s,%s)", (tid, status, n, (err or "")[:500] or None))
    conn.commit()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only")
    a = ap.parse_args()
    sid = os.environ.get("BACKUP_SPREADSHEET_ID", "").strip()
    if not sid:
        sys.exit("BACKUP_SPREADSHEET_ID missing")
    book = Book(sheets_api(), sid)
    state = {} if a.force else book.read_state()
    new_state: dict[str, str] = dict(state)
    summary: list[list] = []
    failed = 0
    started = time.time()
    with psycopg.connect(db_url()) as conn:
        cur = conn.cursor()
        for name, what, sql in TABS:
            if a.only and a.only != name:
                continue
            t = time.time()
            try:
                head, rows = fetch(cur, sql)
                conn.rollback()  # reading only; do not hold a transaction open
                h = digest(head, rows)
                if state.get(name) == h:
                    note, wrote = "unchanged", False
                else:
                    book.write(name, [head] + rows)
                    new_state[name] = h
                    note, wrote = "written", True
                log(cur, conn, sid, name, "ok", len(rows), None, wrote)
                summary.append([name, what, len(rows), len(head), note])
                print(f"{name:26} {note:9} {len(rows):6} rows  ({time.time() - t:.1f}s)")
            except Exception as e:  # one tab failing must not stop the others
                failed += 1
                conn.rollback()
                msg = f"{type(e).__name__}: {e}"
                log(cur, conn, sid, name, "failed", None, msg, False)
                summary.append([name, what, "", "", "FAILED"])
                print(f"{name:26} FAILED  {msg[:200]}")
    if not a.only:
        now = dt.datetime.now(IST).strftime("%d %b %Y, %H:%M IST")
        top = [
            ["Sambhav Stock App: live backup"],
            ["A read-only copy of the app's data. The app rewrites these tabs on a schedule; anything typed here is overwritten."],
            [f"Last checked: {now}" + (f"   ({failed} tab(s) failed on this run, see the list below)" if failed else "")],
            ["The original Google Sheets are not touched by this copy."],
            [],
            ["Tab", "What it holds", "Rows", "Columns", "This run"],
        ]
        book.refresh()
        book.write(README, top + summary, plain=True)
        book.write(STATE, [["tab", "hash"]] + [[k, v] for k, v in new_state.items()], plain=True)
        book.refresh()
        sids = book.tabs
        reqs = []
        if STATE in sids:
            reqs.append({"updateSheetProperties": {"properties": {"sheetId": sids[STATE]["sheetId"], "hidden": True}, "fields": "hidden"}})
        for i, name in enumerate([README] + [t[0] for t in TABS]):  # keep the tabs in the order of the list above
            if name in sids:
                reqs.append({"updateSheetProperties": {"properties": {"sheetId": sids[name]["sheetId"], "index": i}, "fields": "index"}})
        if README in sids:
            reqs.append({"repeatCell": {"range": {"sheetId": sids[README]["sheetId"], "startRowIndex": 0, "endRowIndex": 1},
                                        "cell": {"userEnteredFormat": {"textFormat": {"bold": True, "fontSize": 14}}}, "fields": "userEnteredFormat.textFormat"}})
            reqs.append({"repeatCell": {"range": {"sheetId": sids[README]["sheetId"], "startRowIndex": 5, "endRowIndex": 6},
                                        "cell": {"userEnteredFormat": {"textFormat": {"bold": True}}}, "fields": "userEnteredFormat.textFormat"}})
        if "Sheet1" in sids and len(sids) > 1:
            reqs.append({"deleteSheet": {"sheetId": sids["Sheet1"]["sheetId"]}})
        book.batch(reqs)
    print(f"done in {time.time() - started:.0f}s, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
