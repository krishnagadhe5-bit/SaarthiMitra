"""Builds assets/food-places.ndjson.gz, the food places the server loads for the driver app (src/lib/foodPlaces.js).

    pip install duckdb
    python scripts/build-food-places.py 2026-12-16.0            # a release from https://docs.overturemaps.org
    python scripts/build-food-places.py 2026-12-16.0 raw.parquet # keeps (or reuses) the download

Source: Overture Maps "places" theme (no OpenStreetMap data). Free to copy, change and show in an app:
CDLA-Permissive-2.0 (Meta, Microsoft and others), Apache-2.0 (Foursquare), CC0 (AllThePlaces).
"""
import gzip, json, math, os, re, sys, tempfile
import duckdb

AREA = dict(west=72.6, east=80.95, south=15.55, north=22.1)  # Maharashtra and the roads just across its borders
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'food-places.ndjson.gz')
MIN_CONFIDENCE = 0.3  # Overture's 0-1 estimate that the place exists
DHABA = re.compile(r'\b(?:dha+b+h?a+|da+bh+a+)\b|ढाबा|धाबा', re.I)  # not 'dabba' (tiffin)
HOTEL = re.compile(r'\bhotel\b|हॉटेल|होटल', re.I)
SKIP = ('alcoholic_beverage_venue', 'bakery', 'dessert', 'ice_cream', 'candy', 'food_court>')


def download(release, path):
    db = duckdb.connect()
    db.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2'; SET http_timeout=60; SET threads=24")
    tax = "array_to_string(taxonomy.hierarchy,'>')"
    db.execute(f"""COPY (SELECT id, names.primary AS name, {tax} AS tax, confidence AS conf, operating_status AS st, phones[1] AS phone,
        addresses[1].freeform AS addr, addresses[1].locality AS city, bbox.xmin AS lng, bbox.ymin AS lat
      FROM read_parquet('s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*', hive_partitioning=1)
      WHERE bbox.xmin BETWEEN {AREA['west']} AND {AREA['east']} AND bbox.ymin BETWEEN {AREA['south']} AND {AREA['north']}
        AND ({tax} ILIKE '%food_and_drink%' OR regexp_matches(lower(names.primary),'dhab|dhaa|ढाबा|धाबा'))) TO '{path}' (FORMAT parquet)""")


def categories(name, tax):
    dhaba, hotel = bool(DHABA.search(name)), bool(HOTEL.search(name))
    if not dhaba and ('food_and_drink' not in tax or any(s in tax for s in SKIP)):
        return None, None
    out = []
    if 'restaurant' in tax and 'fast_food' not in tax: out.append('RESTAURANT')
    if dhaba: out += ['DHABA'] + ([] if 'RESTAURANT' in out else ['RESTAURANT'])
    if hotel: out += ['HOTEL'] + ([] if 'RESTAURANT' in out else ['RESTAURANT'])
    if not dhaba and not hotel:
        if 'fast_food' in tax or 'food_truck' in tax or 'casual_eatery' in tax and 'cafe' not in tax: out.append('FAST_FOOD')
        elif 'cafe' in tax or 'non_alcoholic' in tax: out.append('CAFE')
    out = out or ['RESTAURANT']
    kind = next(k for c, k in (('DHABA', 'DHABA'), ('HOTEL', 'HOTEL'), ('CAFE', 'CAFE'), ('FAST_FOOD', 'FOOD_STALL'), ('RESTAURANT', 'RESTAURANT')) if c in out)
    return kind, out


def phone(raw):
    d = re.sub(r'\D', '', raw or '')
    d = d[2:] if len(d) == 12 and d.startswith('91') else d[1:] if len(d) == 11 and d.startswith('0') else d
    return '+91' + d if len(d) == 10 and d[0] != '0' else None


def text(s, most):
    s = re.sub(r'\s+', ' ', s or '').strip(' ,')
    return s[:most] or None


def main():
    release = sys.argv[1]
    raw = sys.argv[2] if len(sys.argv) > 2 else os.path.join(tempfile.mkdtemp(), 'raw.parquet')
    if not os.path.exists(raw): download(release, raw)
    rows = duckdb.connect().execute(f"SELECT id, name, coalesce(tax,''), conf, st, phone, addr, city, lat, lng FROM '{raw}' ORDER BY phone IS NULL, conf DESC, id").fetchall()
    kept, near = [], {}
    for id_, name, tax, conf, status, tel, addr, city, lat, lng in rows:
        name = text(name, 90)
        if not name or not re.search(r'[^\W\d_]', name) or status == 'permanently_closed' or (conf or 0) < MIN_CONFIDENCE: continue
        kind, cats = categories(name, tax)
        if not kind: continue
        # The same name within about 150 m is the same place; the row with a phone number came first and stays.
        key, cx, cy = re.sub(r'[\W_]+', '', name.lower()), round(lat / 0.0014), round(lng / 0.0014)
        if any((key, cx + i, cy + j) in near for i in (-1, 0, 1) for j in (-1, 0, 1)): continue
        near[(key, cx, cy)] = True
        kept.append([id_, name, kind, cats, phone(tel), text(addr, 200), text(city, 80), round(lat, 6), round(lng, 6)])
    kept.sort(key=lambda r: (r[7], r[8]))
    with gzip.GzipFile(OUT, 'wb', compresslevel=9, mtime=0) as f:
        f.write((json.dumps({'release': f'overture-{release}', 'count': len(kept)}) + '\n').encode())
        for r in kept: f.write((json.dumps(r, ensure_ascii=False, separators=(',', ':')) + '\n').encode())
    kinds = {k: sum(k in r[3] for r in kept) for k in ('RESTAURANT', 'DHABA', 'HOTEL', 'CAFE', 'FAST_FOOD')}
    print(f"{len(kept)} of {len(rows)} places, {sum(bool(r[4]) for r in kept)} with phone, {os.path.getsize(OUT) / 1e6:.1f} MB; {kinds}")


if __name__ == '__main__': main()
