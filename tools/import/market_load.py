"""Load the market list (prospect companies and export buyers) into the database.

The source is the SambhavERP.jsx file of the Claude artifact Harshil shared. It holds client data, so it is kept in data/market/
(not committed). Only the data written in the file is read; none of its code is run.

    python tools/import/market_load.py data/market/SambhavERP.jsx            # count only, writes nothing
    python tools/import/market_load.py data/market/SambhavERP.jsx --write

Loading again updates the company details and keeps who each company is assigned to, its status and its notes.
"""
import json
import pathlib
import re
import sys
import time
from collections import Counter

import psycopg

ROOT = pathlib.Path(__file__).resolve().parents[2]
SEGMENT = {"E": "end_user", "T": "trader", "U": "unclassified"}

# the file has hundreds of spellings of the same materials; each is put in the first group it fits
GROUPS = [
    ("Pipes and tubes", r"PIPE|SMLS|SEAMLESS|TUBE"),
    ("Round bars", r"ROUND|\bBARS?\b|REBAR"),
    ("Structural", r"BEAM|STRUCTUR|CHANNEL|ANGLE|\bRAIL"),
    ("Stainless", r"STAINLESS|\bSS\b|S\.\s?S|HRSS|CRSS|72(19|20)\d"),
    ("High manganese", r"MANGAN|MANAGESE|MN\s?-?13|HI-?\s?MN|HADFIELD"),
    ("Wear plate", r"ABRASION|WEAR|ROCK\s?HARD|ROCKSTAR|EVONITH\s?HARD|UTTAM\s?HARD|EVERHARD|HARDOX|PERDURE|\bNM\s?-?\d{3}"),
    ("Boiler quality (BQ)", r"\bBQ\b|SA\s?-?516|516\s?GR|SA\s?-?387|A516"),
    ("High strength", r"S\s?690|S\s?700|S\s?960|HIGH TENSILE|STRENX|WELDOX"),
    ("Heat treated", r"HEAT TREATED|HTPL|Q\s?&\s?T"),
    ("Carbon and EN grades", r"\bC\s?-?\s?(45|55)|\bEN\s?-?\s?\d{1,2}\b|S45C|4140"),
    ("Cold rolled", r"\bCR\b|CRCA|CRSS|COLD"),
    ("HR coil and sheet", r"HRPO|COIL|SHEET"),
    ("Alloy steel plate", r"ALLOY"),
    ("HR / MS plate", r"PLATE|\bHR\b|HOT ROLLED|\bMS\b"),
]


def group_of(material: str) -> str:
    s = material.upper()
    return next((name for name, rx in GROUPS if re.search(rx, s)), "Other")


def read_source(path: pathlib.Path):
    src = path.read_text(encoding="utf-8")

    def value_after(marker: str):
        return json.JSONDecoder().raw_decode(src, src.index(marker) + len(marker))[0]

    words = set(json.loads("[" + re.search(r"const GEO_STATE_WORDS = new Set\(\[(.*?)\]\)", src, re.S).group(1).rstrip(", \n") + "]"))
    noise = re.compile(re.search(r"const CITY_NOISE = /(.+)/gi;", src).group(1), re.I)
    return value_after("const DATA = "), value_after("const EXPORT_BUYERS = "), words, noise


def city_finder(words, noise):
    """The file holds no city: take it from the PIN code's area text, else from a "CITY / PINCODE" address."""

    def clean(raw: str) -> str:
        s = re.sub(r"\(.*?\)", " ", raw).split(",")[0]
        s = noise.sub(" ", s)
        s = " ".join(re.sub(r"[^A-Za-z ]+", " ", s).split())
        out = " ".join([w for w in s.split(" ") if len(w) > 1 and w.lower() not in words][:2])
        if len(out) < 3 or out.lower() in words:
            return ""
        return " ".join(w.upper() if len(w) <= 2 else w.capitalize() for w in out.split())

    def city(address: str, pins: list, pa: dict):
        for p in pins:
            text = pa.get(p)
            if text:
                m = re.search(r",\s*([A-Za-z][A-Za-z .]*?)\s+district", text, re.I)
                found = (clean(m.group(1)) if m else "") or clean(re.split(r"[,/:(–-]", text)[0])
                if found:
                    return found
        parts = address.split("/")
        if len(parts) >= 2 and re.search(r"\d{6}", parts[-1]):
            seg = "/".join(parts[:-1]).strip()
            if len(re.sub(r"[^A-Za-z ]+", " ", seg).split()) <= 4:
                return clean(seg) or None
        return None

    return city


def build(data, export, words, noise):
    codes, find_city = data["D"], city_finder(words, noise)
    companies, suppliers = [], []
    for state_code, state in data["S"].items():
        pa = state.get("pa", {})
        for r in state["r"]:
            gstin, name, seg, tier, score, pins, value, txns, mats, relevance, keys = r[:11]
            address = r[11] if len(r) > 11 else ""
            owner = r[12] if len(r) > 12 else ""
            pins = [p for p in pins.split(",") if p]
            mats = [m for m in mats.split("|") if m]
            companies.append((
                gstin, name.replace("(Name Not In Gst Data)", "Name not in GST data").strip(), SEGMENT[seg], tier, score, value, txns,
                mats, sorted({group_of(m) for m in mats}), relevance, state_code, state["n"], find_city(address, pins, pa),
                list(dict.fromkeys(pa[p] for p in pins if p in pa)), pins, address or None, [o for o in owner.split("/") if o],
            ))
            suppliers += [(gstin, codes.get(k, k)) for k in dict.fromkeys(keys.split(",")) if k]
    buyers = [(b["id"], b["n"], b["c"], b["v"], b["t"], b["m"], [codes.get(k, k) for k in b["x"]]) for b in export["buyers"]]
    return companies, list(dict.fromkeys(suppliers)), buyers


def database_url() -> str:
    for base in (ROOT / "web" / ".env.local", ROOT / ".env.local"):
        if base.exists():
            for line in base.read_text(encoding="utf-8").splitlines():
                if line.startswith("DATABASE_URL="):
                    return line.split("=", 1)[1].strip().strip('"')
    sys.exit("DATABASE_URL missing")


def connect():
    for attempt in range(1, 5):
        try:
            return psycopg.connect(database_url(), connect_timeout=30)
        except psycopg.OperationalError:
            if attempt == 4:
                raise
            time.sleep(3)


COLS = ("gstin, name, segment, tier, score, value_inr, txns, materials, material_groups, relevance, state_code, state, city, areas, pins, "
        "address, territory")


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    companies, suppliers, buyers = build(*read_source(pathlib.Path(sys.argv[1])))
    print(f"companies {len(companies)}  supplier links {len(suppliers)}  export buyers {len(buyers)}")
    print("with a city", sum(bool(c[12]) for c in companies), "| with an area", sum(bool(c[13]) for c in companies))
    print("material groups", Counter(g for c in companies for g in c[8]).most_common())
    if "--write" not in sys.argv:
        print("Nothing written. Add --write to load.")
        return
    updates = ", ".join(f"{c} = excluded.{c}" for c in COLS.split(", ") if c != "gstin")
    with connect() as conn, conn.cursor() as cur:  # one transaction: all of it or none
        cur.executemany(
            f"insert into public.market_companies ({COLS}) values ({', '.join(['%s'] * 17)}) "
            f"on conflict (gstin) do update set {updates}, updated_at = now()", companies)
        cur.execute("select gstin, id from public.market_companies")
        ids = dict(cur.fetchall())
        cur.execute("delete from public.market_suppliers where company_id = any(%s)", ([ids[c[0]] for c in companies],))
        cur.executemany("insert into public.market_suppliers (company_id, supplier) values (%s, %s)", [(ids[g], s) for g, s in suppliers])
        cur.executemany(
            "insert into public.market_export_buyers (code, name, country, value_inr, shipments, materials, suppliers) values (%s,%s,%s,%s,%s,%s,%s) "
            "on conflict (code) do update set name = excluded.name, country = excluded.country, value_inr = excluded.value_inr, "
            "shipments = excluded.shipments, materials = excluded.materials, suppliers = excluded.suppliers", buyers)
        cur.execute(
            "insert into public.audit_log (actor_type, action, table_name, after_data) values ('system', 'market_loaded', 'market_companies', %s)",
            (json.dumps({"companies": len(companies), "export_buyers": len(buyers)}),))
    print("Loaded.")


if __name__ == "__main__":
    main()
