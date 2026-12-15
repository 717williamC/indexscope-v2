"""Generate the same educational assets for self-contained and Pages builds."""
import ast
import json
from pathlib import Path

source = Path(__file__).resolve().parent
root = source.parents[1]
engine = root / '.github/engine'
tree = ast.parse((engine / 'research/discovery.py').read_text())
models = next(node.value for node in tree.body if isinstance(node, ast.Assign)
              and node.targets[0].id == 'MODELS')
weights = {key.value: {kw.arg: kw.value.value for kw in value.keywords}
           for key, value in zip(models.keys, models.values)}
assert len(weights) == 8 and all(sum(w.values()) == 100 for w in weights.values())
for ext, release, canonical in [('js','app.js','research.js'), ('css','styles.css','style.css')]:
    text = (source / ('guide.'+ext)).read_text().replace('__WEIGHTS__',json.dumps(weights))
    marker = '\n/* IndexScope education begins */\n'
    for path in (root / release, engine / 'dashboard_v2' / canonical):
        path.write_text(path.read_text().split(marker)[0] + marker + text)
