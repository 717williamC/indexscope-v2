# Learn & Methodology

Edit guide.js and guide.css here. Run from the repository root with Python 3.12, the engine requirements, Chromium and Node Playwright installed.

```sh
python .github/learn/sync.py
git diff --exit-code -- index.html open.js .github/engine/research/discovery.py
site=$(mktemp -d)
cp index.html app.js styles.css local.html open.js public.html "$site/"
cp -r versions "$site/"
PYTHONPATH=.github/engine python -B - "$site" <<'PY'
import json,sys
from pathlib import Path
from operational.refresh import render
d=json.loads(Path("index.html").read_text().split('id="snapshot">')[1].split("</script>")[0])
Path(sys.argv[1],"rebuild.html").write_bytes(render(d))
PY
python -m http.server 3157 --bind 127.0.0.1 --directory "$site"
```

In a second shell, supply the path to the approved private ZIP. Never put a ZIP in the served folder or commit it.

```sh
node .github/learn/test.cjs http://127.0.0.1:3157/ /path/to/IndexScope-V2-Complete-Private.zip
```

The synchronizer reads the literal model weights from the vendored Python source without executing the engine. It appends the same educational module and scoped styles to the Pages application and canonical inline builder. Existing archived files are intentionally frozen. The refresh workflow preserves the external scripts and styles on each promotion. The existing public homepage embeds its previously published snapshot. The optional local.html page uses the unchanged hash-checked ZIP loader. No private package is required for #learn.
