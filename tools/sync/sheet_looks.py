"""The stock and payment sheets as they look: copies the colours, column widths, merged titles, hidden rows, notes and links of every tab into public.sheet_looks,
so the app can show an exact copy of the sheet. Read-only on the sheets: nothing is ever written to them.

  python tools/sync/sheet_looks.py             copy every tab of these sheets
  python tools/sync/sheet_looks.py --out DIR   write the pictures to files instead of the database (to look at them first)

A tab is fetched on its own (the whole workbook in one answer is over 100 MB), four at a time. A tab that did not change is not written again.
A tab that cannot be read keeps its last picture, and the run ends with an error so it is noticed.
"""
import argparse
import hashlib
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg
from google.auth.transport.requests import AuthorizedSession
from google.oauth2 import service_account

sys.path.insert(0, str(Path(__file__).resolve().parent))
import os  # noqa: E402

import sheets_sync  # noqa: E402

KEYS = ("wb1_stock_ims", "wb2_stock_spf_rs", "spf_payment_better", "sai_payment_better")
API = "https://sheets.googleapis.com/v4/spreadsheets/"
FIELDS = ("sheets(properties(gridProperties(frozenRowCount)),merges,data(columnMetadata(pixelSize,hiddenByUser),rowMetadata(hiddenByUser,hiddenByFilter),"
          "rowData(values(formattedValue,hyperlink,note,effectiveFormat(backgroundColor,horizontalAlignment,borders(bottom(style)),"
          "textFormat(foregroundColor,bold,italic,strikethrough,fontSize))))))")


def session() -> AuthorizedSession:
    raw = os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON")
    if raw:
        creds = service_account.Credentials.from_service_account_info(json.loads(raw), scopes=sheets_sync.SCOPES)
    else:
        creds = service_account.Credentials.from_service_account_file(str(sheets_sync.ROOT / "secrets" / "google-service-account.json"), scopes=sheets_sync.SCOPES)
    return AuthorizedSession(creds)


def get(url: str, params: dict) -> dict:
    for attempt in range(4):
        r = session().get(url, params=params, timeout=120)
        if r.status_code == 200:
            return r.json()
        if r.status_code not in (429, 500, 502, 503) or attempt == 3:
            raise RuntimeError(f"Google {r.status_code}: {r.text[:200]}")
        time.sleep(5 * (attempt + 1))
    raise AssertionError


def colour(c: dict | None, empty: str) -> str:
    return empty if c is None else "%02x%02x%02x" % tuple(round(255 * c.get(k, 0)) for k in ("red", "green", "blue"))


def picture(sheet: dict) -> dict:
    """The compact picture of one tab. A cell is its style number when empty, else [text, style] or [text, style, link, note]; rows without anything to show at the end are left out."""
    grid = (sheet.get("data") or [{}])[0]
    cols, meta, data = grid.get("columnMetadata", []), grid.get("rowMetadata", []), grid.get("rowData", [])
    styles: dict[tuple, int] = {("ffffff", "000000", 0, "", 0, 10): 0}
    rows, width = [], 0
    for i, rd in enumerate(data):
        cells = []
        for j, v in enumerate(rd.get("values", [])):
            f = v.get("effectiveFormat") or {}
            t = f.get("textFormat") or {}
            text = v.get("formattedValue", "")
            marks = (1 if t.get("bold") else 0) | (2 if t.get("italic") else 0) | (4 if t.get("strikethrough") else 0)
            line = 1 if (f.get("borders") or {}).get("bottom", {}).get("style") not in (None, "NONE") else 0
            # what the text looks like does not matter in an empty cell
            key = (colour(f.get("backgroundColor"), "ffffff"), colour(t.get("foregroundColor"), "000000") if text else "000000", marks if text else 0,
                   f.get("horizontalAlignment", "")[:1] if text else "", line, t.get("fontSize", 10) if text else 10)
            s = styles.setdefault(key, len(styles))
            link, note = v.get("hyperlink"), v.get("note")
            cells.append([text, s, link or "", note] if note else [text, s, link] if link else [text, s] if text else s)
            if text:
                width = max(width, j + 1)
        while cells and cells[-1] == 0:
            cells.pop()
        m = meta[i] if i < len(meta) else {}
        rows.append([1 if m.get("hiddenByUser") or m.get("hiddenByFilter") else 0, cells])
    while rows and not any(isinstance(c, list) for c in rows[-1][1]):
        rows.pop()
    merges = [[m.get("startRowIndex", 0), m["endRowIndex"], m.get("startColumnIndex", 0), m["endColumnIndex"]] for m in sheet.get("merges", []) if "endRowIndex" in m and "endColumnIndex" in m]
    return {
        "frozen": sheet.get("properties", {}).get("gridProperties", {}).get("frozenRowCount", 0),
        "cols": [[c.get("pixelSize", 100), 1 if c.get("hiddenByUser") else 0] for c in cols[:width]],
        "styles": [list(k) for k in styles],
        "merges": [m for m in merges if m[0] < len(rows) and m[2] < width],
        "rows": [[h, c[:width]] for h, c in rows],
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out")
    a = ap.parse_args()
    failed = 0
    with psycopg.connect(sheets_sync.db_url()) as conn:
        cur = conn.cursor()
        cur.execute("select key, spreadsheet_id, coalesce(skip_tabs, '{}') from public.sheet_sources where active and key = any(%s) order by key", (list(KEYS),))
        sources = cur.fetchall()
        conn.commit()  # nothing is held open while Google answers
        jobs = []
        for key, sid, skip in sources:
            props = get(API + sid, {"fields": "sheets(properties(title,index,hidden))"})["sheets"]
            jobs += [(key, sid, p["title"], p.get("index", 0)) for p in (s["properties"] for s in props) if not p.get("hidden") and p["title"] not in skip]

        def one(job):
            key, sid, title, index = job
            t = time.time()
            try:
                tab = "'" + title.replace("'", "''") + "'"
                return job, picture(get(API + sid, {"includeGridData": "true", "ranges": tab, "fields": FIELDS})["sheets"][0]), time.time() - t
            except Exception as e:  # keep going with the other tabs
                return job, e, time.time() - t

        with ThreadPoolExecutor(4) as pool:
            for (key, _, title, index), look, secs in pool.map(one, jobs):
                if isinstance(look, Exception):
                    failed += 1
                    print(f"{key} / {title}: FAILED {type(look).__name__}: {str(look)[:160]}")
                    continue
                text = json.dumps(look, ensure_ascii=False, separators=(",", ":"))
                if a.out:
                    Path(a.out).mkdir(parents=True, exist_ok=True)
                    (Path(a.out) / f"{key}__{title.replace('/', '_')}.json").write_text(text, encoding="utf-8")
                    done = "written to a file"
                else:
                    digest = hashlib.sha1(text.encode()).hexdigest()
                    cur.execute("""insert into public.sheet_looks (source_key, tab, position, look, look_hash) values (%s,%s,%s,%s::jsonb,%s)
                                   on conflict (source_key, tab) do update set position = excluded.position, look = excluded.look, look_hash = excluded.look_hash, changed_at = now(), checked_at = now()
                                   where public.sheet_looks.look_hash <> excluded.look_hash""", (key, title, index, text, digest))
                    done = "copied" if cur.rowcount else "unchanged"
                    cur.execute("update public.sheet_looks set checked_at = now(), position = %s where source_key = %s and tab = %s", (index, key, title))
                    conn.commit()
                print(f"{key} / {title}: {done}, {len(look['rows'])} rows, {len(text) // 1024} KB ({secs:.1f}s)")
        # a tab that is no longer in the sheet (or was hidden there) is no longer shown here
        if not a.out:
            for key, _, _ in sources:
                titles = [j[2] for j in jobs if j[0] == key]
                if titles:
                    cur.execute("delete from public.sheet_looks where source_key = %s and not (tab = any(%s))", (key, titles))
            conn.commit()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
