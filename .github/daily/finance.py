"""Descriptive issuer values. Never use quoted class counts as issuer totals."""

import json, xml.etree.ElementTree as ET
from pathlib import Path
from collections import defaultdict
from market import read, aligned, positive, finite, stamp, day, digest
from inventory import S, F, L, resolve, classification, date
import numpy as np
import pandas as pd


def ratio(a, b):
    return a / b if finite(a) and positive(b) else None


def fresh(d, n=365):
    return bool(d) and 0 <= (date(day) - date(d)).days <= n


def within(x, y, tol):
    return positive(x) and positive(y) and abs(x / y - 1) <= tol


def listed_issuer(doc, tickers):
    # Use SEC trading-symbol dimensions, not suffix guesses.
    path = Path("../field") / (doc["accession"] + ".htm")
    if digest(path) != doc["sha256"] or not fresh(doc["filed"], 180):
        return None
    tree = ET.parse(path)
    contexts = {
        e.get("id"): [x.text for x in e.iter() if x.get("dimension")]
        for e in tree.iter()
        if e.tag.endswith("}context")
    }
    prices = {}
    for e in tree.iter():
        if e.get("name") != "dei:TradingSymbol" or e.text not in tickers:
            continue
        dim = contexts[e.get("contextRef")]
        if len(dim) == 1:
            prices[dim[0]] = S[e.text]["c"]
    if len(prices) != len(tickers):
        return None
    if len(prices) < len(doc["cover"]):
        # Include unlisted B only when filing states equal economics with A and C.
        import re

        text = " ".join(re.sub("<[^>]+>", " ", path.read_text()).split())
        if (
            "Class A, Class B, and Class C stock are identical, except with respect to voting"
            in text
        ):
            prices["us-gaap:CommonClassBMember"] = prices.get(
                "us-gaap:CommonClassAMember"
            )
    total = 0
    for x in doc["cover"]:
        if len(x["dimensions"]) != 1 or not fresh(x["end"], 180):
            return None
        price = prices.get(x["dimensions"][0][1])
        if not positive(price):
            return None
        total += x["shares"] * price
    return total


def reconcile(t, a, doc, previous, group):
    p = S[t]["c"]
    if len(group) > 1:
        total = listed_issuer(doc, group) if doc else None
        return (
            total,
            "SEC class-weighted issuer estimate"
            if total
            else "Multiple listed classes unresolved",
        )
    if not aligned(a, t) or not positive(a.get("marketCap")):
        return (previous, "SEC fallback" if previous else "No aligned issuer value")
    cap = a["marketCap"]
    n = cap / p
    if n < 1e6:
        return None, "Implausible issuer shares"
    if doc and len(doc["cover"]) == 1 and not doc["cover"][0]["dimensions"]:
        cover = doc["cover"][0]
        if fresh(cover["end"], 180) and within(
            cover["shares"], a.get("sharesOutstanding"), 0.01
        ):
            if within(n, cover["shares"], 0.01):
                return cap, "Yahoo · latest SEC cover within 1%"
            return cover["shares"] * p, "SEC common · Yahoo class corroborated"
    if previous and within(cap, previous, 0.02):
        return cap, "Yahoo · SEC within 2%"
    implied = a.get("impliedSharesOutstanding") or a.get("sharesOutstanding")
    if not within(n, implied, 0.01):
        return None, "Yahoo capitalization and implied shares disagree"
    if previous:
        split = stamp(a.get("lastSplitDate"))
        if (
            split
            and resolve(t).get("shares_end")
            and resolve(t)["shares_end"] < split <= day
        ):
            return None, "Split since SEC shares · review"
        if within(cap, previous, 0.05):
            return cap, "Yahoo · SEC difference 2–5%"
        # Match the common class explicitly when the vendor capitalizes additional units.
        shares = a.get("sharesOutstanding")
        if (
            within(previous / p, shares, 0.01)
            and implied > 1.05 * shares
            and fresh(resolve(t).get("shares_end"), 180)
        ):
            return previous, "SEC common · Yahoo class matches, implied units differ"
        return None, "SEC conflict exceeds 5%"
    if not doc or not fresh(doc["filed"], 180):
        return None, "Missing current class evidence"
    cover = doc["cover"]
    if not all(fresh(x["end"], 180) for x in cover):
        return None, "Stale class dates"
    common = [
        x["shares"]
        for x in cover
        if len(x["dimensions"]) == 1
        and x["dimensions"][0][0].endswith("StatementClassOfStockAxis")
        and "Preferred" not in x["dimensions"][0][1]
        and "Diluted" not in x["dimensions"][0][1]
        and "Units" not in x["dimensions"][0][1]
    ]
    # Aggregate agreement screens scale only. It cannot prove conversion rights.
    if (
        common
        and within(n, sum(common), 0.02)
        and any(within(a.get("sharesOutstanding"), count, 0.02) for count in common)
    ):
        return cap, "Yahoo issuer estimate · SEC share scale within 2%"
    if (
        common
        and within(a.get("sharesOutstanding"), sum(common), 0.001)
        and n > sum(common) * 1.05
    ):
        return sum(common) * p, "SEC common · implied units excluded"
    return None, "Unreconciled conversion or units"


def calculate(r, c, cap, a):
    b = c["bs"]
    f = c["ttm"]
    flow = fresh(c.get("ttm_end"))
    bs = fresh(c["bs_end"])
    match = flow and bs and c["bs_end"] == c.get("ttm_end")
    industrial = not r["fin"] and "REIT" not in r["industry"].upper()
    eq = b.get("equity") if bs else None
    income = f.get("netinc") if flow else None
    sales = f.get("revenue") if flow else None
    op = f.get("opinc") if flow and industrial else None
    cash = b.get("cash")
    debt = [b.get(k) for k in ("ltdebt", "stdebt", "shortborrow")]
    total = sum(debt) if bs and all(finite(x) and x >= 0 for x in debt) else None
    debt_source = "SEC components" if total is not None else "Incomplete"
    if (
        total is None
        and bs
        and stamp(a.get("mostRecentQuarter")) == c["bs_end"]
        and a.get("financialCurrency") == "USD"
        and positive(a.get("totalDebt"))
    ):
        total = a["totalDebt"]
        debt_source = "Yahoo total debt · may include leases"
    nd = total - cash if finite(total) and finite(cash) and industrial else None
    ev = cap + nd if finite(nd) and cap else None
    ebitda = op + f["da"] if finite(op) and finite(f.get("da")) else None
    fcf = (
        f["ocf"] - f["capex"]
        if industrial
        and flow
        and finite(f.get("ocf"))
        and finite(f.get("capex"))
        and f["capex"] >= 0
        else None
    )
    r.update(
        mcap=cap,
        pe=ratio(cap, income),
        pb=ratio(cap, eq),
        ps=ratio(cap, sales) if industrial else None,
        fcf_yield=ratio(fcf, cap),
        evUSD=ev,
        ev_ebitda=ratio(ev, ebitda) if match else None,
        gross_m=ratio(f.get("gross"), sales) if industrial else None,
        op_m=ratio(op, sales),
        net_m=ratio(income, sales),
        roe=ratio(income, eq) if match else None,
        roic=ratio(0.79 * op, eq + nd)
        if match and finite(op) and finite(eq) and finite(nd)
        else None,
        cash_conv=ratio(f.get("ocf"), income) if industrial else None,
        int_cov=ratio(op, f.get("interest")),
        netdebt_ebitda=ratio(nd, ebitda) if match else None,
        cur_ratio=ratio(b.get("curassets"), b.get("curliab"))
        if industrial and bs
        else None,
        debt_eq=ratio(total, eq),
        debtBasis=debt_source,
        totalDebtUSD=total,
        forwardPE=a.get("forwardPE") if positive(a.get("forwardPE")) else None,
        dividendRate=a.get("dividendRate") if positive(a.get("dividendRate")) else None,
    )
    # Preserve annual model factors and the source's net-income growth convention.
    for key, k in [("revenue", "rev"), ("netinc", "eps")]:
        h = r["hist"][key]
        dates = sorted(x for x in h if x <= day)
        for years in (1, 3):
            seq = dates[-years - 1 :]
            out = None
            if (
                len(seq) == years + 1
                and fresh(seq[-1], 550)
                and all(
                    320 <= (date(y) - date(x)).days <= 410 for x, y in zip(seq, seq[1:])
                )
                and positive(h[seq[0]])
                and positive(h[seq[-1]])
            ):
                out = (h[seq[-1]] / h[seq[0]]) ** (1 / years) - 1
            r[k + "_g" + str(years)] = out
    return dict(ey=ratio(income, cap), ebitda_ev=ratio(ebitda, ev) if match else None)


def composites(funds, extra):
    parts = {
        "Value": "ey fcf_yield ebitda_ev -ps -pb",
        "Quality": "roic roe op_m gross_m cash_conv margin_stab",
        "Strength": "int_cov -netdebt_ebitda cur_ratio -debt_eq",
        "Growth": "rev_g1 rev_g3 eps_g1 eps_g3",
    }
    skip = "ps ebitda_ev fcf_yield op_m gross_m roic cash_conv margin_stab int_cov netdebt_ebitda cur_ratio".split()
    df = pd.DataFrame.from_dict(funds, orient="index")
    for t, r in funds.items():
        hist = r["hist"]
        m = [
            ratio(v, hist["revenue"].get(d))
            for d, v in hist["opinc"].items()
            if d <= day
        ]
        m = list(filter(finite, m))
        extra[t]["margin_stab"] = -np.std(m) if len(m) >= 3 and not r["fin"] else None
    df = df.join(pd.DataFrame.from_dict(extra, orient="index"))
    for key, fields in parts.items():
        ranks = []
        for field in fields.split():
            k = field.lstrip("-")
            x = pd.to_numeric(df[k], errors="coerce") * (
                -1 if field.startswith("-") else 1
            )
            ranks.append(x.groupby(df.sector).rank(pct=True) * 100)
        ranks = pd.concat(ranks, axis=1)
        applies = pd.DataFrame(
            {k: ~df.fin if k in skip else True for k in ranks}, index=df.index
        )
        have = (ranks.notna() & applies).sum(axis=1)
        df[key] = (
            ranks.fillna(50)
            .where(applies)
            .mean(axis=1)
            .where(have >= np.where(df.fin, 1, 2))
        )
        df[key + "_cov"] = have.astype(str) + " of " + applies.sum(axis=1).astype(str)
    vals = df[list(parts)]
    w = pd.Series(L["weights"])
    df["Overall"] = (vals.mul(w).sum(axis=1) / vals.notna().mul(w).sum(axis=1)).where(
        vals.count(axis=1) >= 3
    )
    df["rank"] = df.Overall.rank(ascending=False, method="min")
    df["sector_rank"] = df.Overall.groupby(df.sector).rank(
        ascending=False, method="min"
    )
    for t, r in funds.items():
        for k in [
            *parts,
            *[k + "_cov" for k in parts],
            "Overall",
            "rank",
            "sector_rank",
        ]:
            v = df.at[t, k]
            r[k] = v if isinstance(v, str) else float(v) if pd.notna(v) else None


def special_basis(doc, period, n):
    """Conversion and consolidation checks from filing facts, never a price override."""
    file = Path("../field") / (doc["accession"] + ".htm")
    if digest(file) != doc["sha256"]:
        raise ValueError("SEC bytes changed")
    import html, re

    text = " ".join(html.unescape(re.sub("<[^>]+>", " ", file.read_text())).split())
    treasury = re.search(
        r"([0-9,]+) \(which number includes ([0-9,]+) issued shares held by the registrant\)",
        text,
    )
    if treasury:
        issued, held = [int(x.replace(",", "")) for x in treasury.groups()]
        if issued in [r["shares"] for r in doc["cover"]] and within(
            n, issued - held, 0.001
        ):
            return issued - held, "Yahoo · SEC net of issuer-held shares"
    issuer = [r["shares"] for r in doc["cover"] if not r["dimensions"]]
    if len(issuer) == 1:
        held = re.search(
            r"Includes ([0-9,]+) shares of common stock held by ([^.*]+)", text
        )
        if held and "Excludes " + held[1] + " shares" in text:
            net = issuer[0] - int(held[1].replace(",", ""))
            if within(n, net, 0.00001):
                return net, "Yahoo · SEC net of subsidiary-held shares"
        issue = re.search(
            r"delivered approximately ([0-9.]+) million shares of [^ ]+ common stock to",
            text,
        )
        if issue and "which we acquired on" in text:
            total = issuer[0] + float(issue[1]) * 1e6
            if within(n, total, 0.001):
                doc["structuralBreak"] = True
                return (
                    total,
                    "Yahoo · acquisition issuance reconciled, pre-deal ratios withheld",
                )
        if "Employee benefit trust" in text:
            sec = Path("../field")
            records = json.loads((sec / (doc["cik"] + ".sub")).read_bytes())["filings"][
                "recent"
            ]
            for i, acc in enumerate(records["accessionNumber"]):
                if records["form"][i] != "10-K" or not fresh(records["filingDate"][i]):
                    continue
                annual = sec / (acc + ".htm")
                if (
                    not annual.exists()
                    or digest(annual)
                    != "de28eb5d78c31aef17ef0ab870601cfdeb720c33a4aaf0a6ad62598ed8fba8df"
                ):
                    continue
                prose = " ".join(
                    html.unescape(re.sub("<[^>]+>", " ", annual.read_text())).split()
                )
                trust = re.search(
                    r"employee benefit trust that hel *d ([0-9.]+) million shares",
                    prose,
                )
                unchanged = re.search(
                    r"Employee benefit trust \( ([0-9,]+) \) \( ([0-9,]+) \)", text
                )
                if (
                    trust
                    and unchanged
                    and unchanged[1] == unchanged[2]
                    and "Stock held by the trust is not considered outstanding" in prose
                ):
                    net = issuer[0] - float(trust[1]) * 1e6
                    if within(n, net, 0.00001):
                        doc["actionURL"] = (
                            "https://www.sec.gov/Archives/edgar/data/"
                            + doc["cik"]
                            + "/"
                            + acc.replace("-", "")
                            + "/"
                            + records["primaryDocument"][i]
                        )
                        return (
                            net,
                            "Yahoo · consistent with annual trust exclusion, count inferred",
                        )
    root = ET.parse(file)
    contexts = {e.get("id"): e for e in root.iter() if e.tag.endswith("}context")}
    facts = defaultdict(dict)
    for e in root.iter():
        key = e.get("name", "").split(":")[-1]
        if key not in (
            "CommonStockConversionRate",
            "GeneralPartnersCapitalAccountUnitsOutstanding",
            "LimitedPartnersCapitalAccountUnitsOutstanding",
            "MembershipInterests",
        ):
            continue
        ctx = contexts[e.get("contextRef")]
        d = ctx.find(".//{*}instant")
        if d is None or d.text != period or e.get("sign"):
            continue
        dims = tuple(x.text for x in ctx.iter() if x.get("dimension"))
        try:
            value = float("".join(e.itertext()).replace(",", "")) * 10 ** int(
                e.get("scale", "0")
            )
        except ValueError:
            continue
        if value > 0:
            facts[key][dims] = value
    rates = facts["CommonStockConversionRate"]
    if rates:
        rates[("us-gaap:CommonClassAMember",)] = 1
        rows = doc["cover"]
        keys = [tuple(x[1] for x in row["dimensions"]) for row in rows]
        if set(keys) == set(rates) and len(set(keys)) == len(rows):
            eq = sum(r["shares"] * rates[k] for r, k in zip(rows, keys))
            if within(n, eq, 0.01):
                return eq, "Yahoo · SEC as-converted common scale"
    for dims, gp in facts["GeneralPartnersCapitalAccountUnitsOutstanding"].items():
        lp = facts["LimitedPartnersCapitalAccountUnitsOutstanding"].get(dims)
        if (
            lp
            and within(n, gp + lp, 0.01)
            and gp == sum(x["shares"] for x in doc["cover"])
        ):
            return gp, "SEC common only · Yahoo includes partnership units"
    total = facts["MembershipInterests"].get(())
    if total and within(n, total, 0.01) and doc.get("equivalent"):
        return doc["equivalent"], "SEC common only · Yahoo aligns with LLC interests"
    return None, None


def enrich(meta, docs, patch, funds, out):
    from market import cache, base
    import csv

    from reuse import eligible
    reviewed=eligible()
    issuer = defaultdict(list)
    for t in funds:
        issuer[id(resolve(t))].append(t)
    obs = json.loads((cache / "observations.json").read_bytes())
    report = []
    extra = {}
    for t, r in funds.items():
        c = resolve(t)
        a = read("info", t)
        doc = docs.get(t)
        group = issuer[id(c)]
        previous = r["mcap"]
        cap, basis = reconcile(t, a, doc, previous, group)
        if not aligned(a, t):
            a = {}
        if doc:
            if digest(Path("../field") / (doc["accession"] + ".htm")) != doc["sha256"]:
                raise ValueError("SEC source changed")
            if doc["filed"] > day:
                raise ValueError("future filing")
        if (
            doc
            and positive(a.get("marketCap"))
            and len(group) == 1
            and (not cap or classification(t) != "usable")
        ):
            amount, method = special_basis(
                doc, c["bs_end"], a["marketCap"] / r["price"]
            )
            if amount:
                cap = (
                    a["marketCap"]
                    if method.startswith("Yahoo")
                    else amount * r["price"]
                )
                basis = method
        if not cap and doc and positive(a.get("sharesOutstanding")):
            event = subsequent_event(t, doc, a)
            if event:
                cap, basis = a["marketCap"], event
        if not doc and t in reviewed:
            cap,basis,doc=reviewed[t]
            docs[t]=doc
        if basis.startswith("Yahoo"):
            meta["dates"][t] = day
        elif doc and cap and basis != "SEC fallback":
            meta["dates"][t] = doc["cover"][0]["end"]
        if not cap:
            meta["dates"][t] = None
        extra[t] = calculate(r, c, cap, a)
        if doc and doc.get("structuralBreak"):
            r.update(dict.fromkeys("pe pb ps fcf_yield evUSD ev_ebitda".split()))
            extra[t] = {"ey": None, "ebitda_ev": None}
        if r["totalDebtUSD"] != None and "debt" in meta["omit"].get(t, []):
            meta["omit"][t].remove("debt")
        old = patch[t]
        old.update({k: v for k, v in r.items() if v != F[t].get(k) or k in old})
        old.update(
            shareObs=a.get("sharesOutstanding") if a else None,
            capBasis=basis,
            issuerKey=min(group),
            providerCap=a.get("marketCap"),
            quoteDate=stamp(a.get("regularMarketTime")),
            barNote=obs[t].get("excluded") or obs[t]["closeSource"],
            providerPE=a.get("trailingPE"),
            providerPB=a.get("priceToBook"),
        )
        entry = dict(
            ticker=t,
            **obs[t],
            before=F[t]["mcap"],
            review1=previous,
            yahoo=a.get("marketCap"),
            after=cap,
            method=basis,
            issuer=min(group),
            classShares=a.get("sharesOutstanding"),
            impliedShares=a.get("impliedSharesOutstanding"),
            balance=c["bs_end"],
            flows=c.get("ttm_end"),
            debtSource=r["debtBasis"],
            cashYield=ratio(r.get("dividendRate"), r["price"]),
            yahooROE=a.get("returnOnEquity"),
            yahooNetMargin=a.get("profitMargins"),
            yahooSalesGrowth=a.get("revenueGrowth"),
            yahooEarningsGrowth=a.get("earningsGrowth"),
            yahooDebtEquity=a.get("debtToEquity"),
            yahooQuarter=stamp(a.get("mostRecentQuarter")),
            yahooBookValue=a.get("bookValue"),
            perShareCheck=ratio(cap, r["price"]),
            lastSplit=stamp(a.get("lastSplitDate")),
            lastSplitFactor=a.get("lastSplitFactor"),
            forwardPE=r["forwardPE"],
            dividendRate=r["dividendRate"],
            yahooPE=a.get("trailingPE"),
            yahooPB=a.get("priceToBook"),
            eventURL=doc.get("actionURL") if doc else None,
            SEC=doc.get("url") if doc else None,
        )
        for k in (
            "pe",
            "pb",
            "ps",
            "fcf_yield",
            "evUSD",
            "ev_ebitda",
            "roe",
            "gross_m",
            "net_m",
            "op_m",
            "roic",
            "debt_eq",
            "netdebt_ebitda",
            "rev_g1",
            "eps_g1",
        ):
            entry[k] = r[k]
        for kind, key, hist in [
            ("income_stmt", "Net Income", "netinc"),
            ("balance_sheet", "Stockholders Equity", "equity"),
            ("cashflow", "Operating Cash Flow", "ocf"),
        ]:
            frame = read(kind, t)
            vals = frame.get(key, {})
            ends = [d for d, x in vals.items() if d <= day and finite(x)]
            end = max(ends, default=None)
            entry[kind + "Rows"] = len(frame)
            entry[kind + "End"] = end
            entry[kind + "Value"] = vals.get(end)
            source = (
                {c["bs_end"]: c["bs"].get(hist)}
                if hist == "equity"
                else c["annual"].get(hist, {})
            )
            matches = [
                d for d in source if d and end and abs((date(d) - date(end)).days) <= 7
            ]
            sec_end = matches[0] if len(matches) == 1 else None
            entry[kind + "SECdate"] = sec_end
            entry[kind + "SEC"] = source.get(sec_end)
            old[kind + "Annual"] = vals.get(end)
            old[kind + "End"] = end
            if kind == "income_stmt":
                old["operatingRevenueFY"] = frame.get("Operating Revenue", {}).get(end)
            if kind == "cashflow":
                old["capexFY"] = frame.get("Capital Expenditure", {}).get(end)
                old["fcfFY"] = frame.get("Free Cash Flow", {}).get(end)
        entry["operatingRevenueFY"] = old.get("operatingRevenueFY")
        entry["providerFCF"] = old.get("fcfFY")
        entry["sourceTime"] = (
            json.loads((base / "info" / (t + ".json")).read_bytes())["received"]
            if a
            else None
        )
        entry["infoHash"] = digest(base / "info" / (t + ".json")) if a else None
        report.append(entry)
    composites(funds, extra)
    for t, r in funds.items():
        flags = [
            x
            for x in r["flags"]
            if x
            not in (
                "Net debt > 4x EBITDA",
                "Interest coverage < 3x",
                "Negative free cash flow",
                "Weak cash conversion",
                "Revenue down 5%+",
            )
        ]
        for k, fn, label in [
            ("netdebt_ebitda", lambda x: x > 4, "Net debt > 4x EBITDA"),
            ("int_cov", lambda x: x < 3, "Interest coverage < 3x"),
            ("fcf_yield", lambda x: x < 0, "Negative free cash flow"),
            ("cash_conv", lambda x: x < 0.7, "Weak cash conversion"),
            ("rev_g1", lambda x: x < -0.05, "Revenue down 5%+"),
        ]:
            if finite(r[k]) and fn(r[k]):
                flags.append(label)
        r["flags"] = flags
        patch[t].update(
            {k: v for k, v in r.items() if v != F[t].get(k) or k in patch[t]}
        )
    meta["yahoo"] = dict(
        day=day,
        source=digest(cache / "manifest.json"),
        coverage=sum(x["quoteAligned"] for x in report),
    )
    with (out / "financial.csv").open("w") as f:
        w = csv.DictWriter(
            f, fieldnames=list(dict.fromkeys(k for row in report for k in row))
        )
        w.writeheader()
        for r in report:
            for k, v in r.items():
                if isinstance(v, str) and v.lstrip().startswith(("=", "+", "-", "@")):
                    r[k] = "'" + v
            w.writerow(r)


def subsequent_event(t, doc, quote):
    """Look only at reviewed subsequent filings. Match the count to independently dated actions."""
    import re, html
    from datetime import datetime

    pins = {
        "0001628280-26-075127": "052616509095e39619741e53e2e7a500eeb1c79b52ccc5633e348ff2fc2143bf",
        "0001609711-26-000141": "c85598a084f2369dfa6e73b8cf8775a4d781a366778aab03b1e63f789ea21269",
        "0000059478-26-000127": "26adce9b573de76001810d553a5705101e79081a335172581f8fe5c8f90d4969",
    }
    if len(doc["cover"]) != 1 or doc["cover"][0]["dimensions"]:
        return None
    before = doc["cover"][0]
    sec = Path("../field")
    records = json.loads((sec / (doc["cik"] + ".sub")).read_bytes())["filings"][
        "recent"
    ]
    for i, acc in enumerate(records["accessionNumber"]):
        if (
            acc not in pins
            or records["form"][i] != "8-K"
            or not doc["filed"] < records["filingDate"][i] <= day
        ):
            continue
        file = sec / (acc + ".htm")
        if digest(file) != pins[acc]:
            raise ValueError("event source changed")
        text = " ".join(html.unescape(re.sub("<[^>]+>", " ", file.read_text())).split())
        doc["actionURL"] = (
            "https://www.sec.gov/Archives/edgar/data/"
            + doc["cik"]
            + "/"
            + acc.replace("-", "")
            + "/"
            + records["primaryDocument"][i]
        )
        count = None
        split = re.search(r"(\d+)-for-(\d+) forward stock split", text)
        redeemed = re.search(r"agreed to repurchase ([\d,]+) shares", text)
        settled = re.search(
            r"Share Repurchases settled on ([A-Za-z]+ \d+, \d{4})", text
        )
        if split:
            factor = int(split[1]) / int(split[2])
            effective = stamp(quote.get("lastSplitDate"))
            action = read("history", t).get(effective, {})
            if (
                effective
                and before["end"] < effective <= day
                and action.get("Stock Splits") == factor
            ):
                count = before["shares"] * factor
                label = "Yahoo · SEC split and dated history agree"
        elif redeemed and settled:
            effective = datetime.strptime(settled[1], "%B %d, %Y").date().isoformat()
            if before["end"] < effective <= day:
                count = before["shares"] - int(redeemed[1].replace(",", ""))
                label = "Yahoo · settled repurchase reconciled to SEC"
        if count == quote.get("sharesOutstanding") and within(
            quote.get("marketCap"), count * quote["regularMarketPrice"], 0.0001
        ):
            return label
    return None
