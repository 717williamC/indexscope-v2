"""Non-derivative Form 4 officer/director purchases, grouped by issuer, once per accession."""

import json, math, os, re, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path
from xml.etree import ElementTree as ET
import requests


def parse(xml, cik):
    root = ET.fromstring(xml)
    if (
        root.findtext("documentType", "").strip() != "4"
        or int(root.findtext("issuer/issuerCik")) != cik
    ):
        raise ValueError("SEC identity mismatch")
    owners = []
    for o in root.findall("reportingOwner"):

        def role(k):
            return o.findtext(
                "reportingOwnerRelationship/" + k, ""
            ).strip().lower() in ("1", "true")

        if not (role("isDirector") or role("isOfficer")):
            continue
        owners.append(
            [
                int(o.findtext("reportingOwnerId/rptOwnerCik")),
                o.findtext("reportingOwnerId/rptOwnerName", "").strip(),
                o.findtext("reportingOwnerRelationship/officerTitle", "").strip()
                or ("Director" if role("isDirector") else "Officer"),
            ]
        )
    if not owners:
        return []
    result = []
    for row in root.findall("nonDerivativeTable/nonDerivativeTransaction"):

        def v(k):
            return row.findtext(k + "/value", "").strip()

        def number(k):
            try:
                x = float(v(k).replace(",", ""))
            except ValueError:
                return None
            return x if math.isfinite(x) and x >= 0 else None

        if (
            row.findtext("transactionCoding/transactionCode", "").strip().upper() != "P"
            or v("transactionAmounts/transactionAcquiredDisposedCode") != "A"
        ):
            continue
        shares = number("transactionAmounts/transactionShares")
        price = number("transactionAmounts/transactionPricePerShare")
        if not shares or not price:
            continue
        result.append(
            dict(
                owners=owners,
                trade=date.fromisoformat(v("transactionDate")).isoformat(),
                shares=shares,
                price=price,
                after=number("postTransactionAmounts/sharesOwnedFollowingTransaction"),
                direct=v("ownershipNature/directOrIndirectOwnership"),
                security=v("securityTitle"),
                joint=len(root.findall("reportingOwner")) > 1,
            )
        )
    return result


clock = threading.Lock()


def get(url):
    for attempt in range(3):
        with clock:
            time.sleep(0.145)
        try:
            r = requests.get(
                url,
                headers={"User-Agent": "IndexScope " + os.environ["SEC_CONTACT"]},
                timeout=25,
            )
        except requests.RequestException:
            if attempt == 2:
                raise
            time.sleep(4)
            continue
        if r.status_code not in [429, 500, 502, 503, 504]:
            break
        time.sleep(4 * (attempt + 1))
    r.raise_for_status()
    return r


def read(path):
    return json.loads(Path(path).read_bytes())


def company(c):
    sub = get(f"https://data.sec.gov/submissions/CIK{c:010d}.json").json()
    if int(sub["cik"]) != c:
        raise ValueError("CIK")
    r = sub["filings"]["recent"]
    return [
        (c, a, d, p)
        for a, d, p, f in zip(
            r["accessionNumber"],
            r["filingDate"],
            r["primaryDocument"],
            r["form"],
            strict=True,
        )
        if f == "4"
    ]


def issuer_record(xml, listed):
    root = ET.fromstring(xml)
    issuer = int(root.findtext("issuer/issuerCik"))
    if issuer != listed and listed not in {
        int(o.text) for o in root.findall("reportingOwner/reportingOwnerId/rptOwnerCik")
    }:
        raise ValueError("EDGAR issuer and owner mismatch")
    return issuer, parse(xml, issuer)


def document(item):
    c, a, d, p = item
    if not re.fullmatch(r"\d{10}-\d\d-\d{6}", a):
        raise ValueError("Accession")
    name = p.split("/")[-1]
    base = f'https://www.sec.gov/Archives/edgar/data/{c}/{a.replace("-","")}/'
    if re.fullmatch(r"[\w.-]+\.xml", name, re.I):
        try:
            return issuer_record(get(base + name).content, c)
        except (requests.RequestException, ET.ParseError, ValueError):
            pass
    xml = re.search(
        rb"<ownershipDocument\b.*?</ownershipDocument>",
        get(base + a + ".txt").content,
        re.S,
    )
    if not xml:
        raise ValueError("Missing XML")
    return issuer_record(xml[0], c)


def collect(name, day, ids, entries, cache):
    since = str(date.fromisoformat(day) - timedelta(days=90))
    items = [r for c in ids for r in entries[c] if since < r[2] <= day]
    sources = {}
    for cik, acc, _, _ in items:
        sources.setdefault(acc, set()).add(cik)
    seen = set()
    rows = []
    gaps = []
    todo = []
    for item in items:
        c, a, d, p = item
        if a in seen:
            continue
        seen.add(a)
        prev = cache.get(a)
        if (
            prev
            and prev["filed"] == d
            and "detail" in prev
            and (prev.get("verified") or (prev["cik"] == c and len(sources[a]) == 1))
        ):
            continue
        todo.append(item)

    def download(item):
        c, a, d, _ = item
        try:
            issuer, detail = document(item)
            return a, dict(cik=issuer, filed=d, detail=detail, verified=True)
        except Exception as e:
            print("Incomplete", a, type(e).__name__, flush=True)
            return a, None

    print(name, "checking", len(todo), "documents", flush=True)
    with ThreadPoolExecutor(6) as pool:
        for a, result in pool.map(download, todo):
            if result is None:
                gaps.append(a)
            else:
                cache[a] = result
    included = 0
    for a in sorted(seen - set(gaps)):
        v = cache[a]
        if v["cik"] not in sources[a]:
            continue
        included += 1
        for b in v["detail"]:
            rows.append(
                dict(b, cik=v["cik"], tickers=ids[v["cik"]], filed=v["filed"], acc=a)
            )
    print(name, day, len(seen), "forms", len(gaps), "gaps", len(rows), "transactions")
    return dict(
        universe=name,
        day=day,
        days=90,
        issuers=len(ids),
        forms=included,
        missing=len(gaps),
        rows=rows,
    )


def main():
    lookup = get("https://www.sec.gov/files/company_tickers.json").json()
    mapping = {r["ticker"]: int(r["cik_str"]) for r in lookup.values()}
    folder = Path(".insider-cache")
    folder.mkdir(exist_ok=True)
    cache = {}

    def import_old(a, r):
        if r.get("buys") == []:
            cache[a] = dict(cik=int(r["cik"]), filed=r["filed"], detail=[])

    large = Path(".form4/insider_cache.json")
    if large.exists():
        for a, r in read(large).items():
            import_old(a, r)
    for p in Path(".smallforms").glob("*.json"):
        import_old(p.stem, read(p))
    state = folder / "state.json"
    if state.exists():
        cache.update(read(state))
    pages = {}
    for name, file in [("large", "index.html"), ("small", "small.html")]:
        data = json.loads(
            Path(file).read_text().split('id="snapshot">')[1].split("</script>")[0]
        )
        ids = {}
        for t in data["library"]["stocks"]:
            ids.setdefault(mapping[t], []).append(t)
        if len(ids) < 0.95 * len(data["library"]["stocks"]):
            raise ValueError("Unexpected issuer coverage")
        pages[name] = (data["technical"], ids)
    with ThreadPoolExecutor(6) as pool:
        keys = sorted(set().union(*(p[1] for p in pages.values())))
        entries = dict(zip(keys, pool.map(company, keys)))
    failed = False
    for name, (day, ids) in pages.items():
        feed = collect(name, day, ids, entries, cache)
        since = str(
            date.fromisoformat(min(d for d, _ in pages.values())) - timedelta(days=100)
        )
        state.write_text(
            json.dumps({a: v for a, v in cache.items() if v["filed"] > since})
        )
        if feed["missing"]:
            failed = True
            continue
        Path("insiders-" + name + ".js").write_text(
            "window.insiderFeed="
            + json.dumps(feed, allow_nan=False, separators=(",", ":")).replace(
                "<", r"\u003c"
            )
            + ";\n"
        )

    if failed:
        raise ValueError("Incomplete documents")


if __name__ == "__main__":
    main()
