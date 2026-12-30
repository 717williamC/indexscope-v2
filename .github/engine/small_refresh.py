"""Stage an independently validated Small Cap close, leaving the prior page untouched on error."""

from pathlib import Path
from tempfile import TemporaryDirectory
from datetime import datetime, timezone
import json, os, requests, subprocess, sys, shutil
from operational.schedule import target
from small_sources import roster


def session():
    day = target(datetime.now(timezone.utc))
    if not day:
        return
    page = Path("small.html")
    old = json.loads(page.read_text().split('id="snapshot">')[1].split("</script>")[0])
    if old["technical"] >= day:
        return
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        cache = Path(".smallforms")
        cache.mkdir(exist_ok=True)
        (root / "forms").symlink_to(cache.resolve(), target_is_directory=True)
        contact = os.environ["SEC_CONTACT"]
        if not contact:
            raise RuntimeError("SEC contact missing")
        for file, url in {
            "spsm.xlsx": "https://www.ssga.com/us/en/intermediary/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spsm.xlsx",
            "ijr.csv": "https://www.ishares.com/us/products/239774/ishares-core-s-p-small-cap-etf/latest-holdings.csv",
            "ciks": "https://www.sec.gov/files/company_tickers.json",
        }.items():
            r = requests.get(
                url,
                headers=(
                    {"User-Agent": "IndexScope " + contact} if file == "ciks" else {}
                ),
                timeout=60,
            )
            r.raise_for_status()
            (root / file).write_bytes(r.content)
        roster(root, day)

        def run(file, *args):
            subprocess.run(
                [
                    sys.executable,
                    "-B",
                    str(Path(__file__).with_name("small_" + file + ".py")),
                    *args,
                ],
                check=True,
            )

        run("insiders", root, day)
        for folder in ["facts", "sc5"]:
            run("collect", root / "spsm.xlsx", root / "ciks", day, root / folder, "env")
        run("quotes", root, day)
        run("finance", root, day, day)
        out = root / "publish"
        run("build", root, out, day)
        run("package", out)
        run("check", out, day)
        if (out / "small.js").read_bytes() != Path("small.js").read_bytes():
            raise RuntimeError("Unexpected client change")
        shutil.copyfile(out / "small.html", page)


if __name__ == "__main__":
    session()
