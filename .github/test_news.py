import os
from unittest.mock import patch
import weekly
with patch.dict(os.environ, TARGET_CLOSE="2026-12-18",GITHUB_WORKSPACE="/tmp", GITHUB_REPOSITORY="717williamC/indexscope-v2"), patch("subprocess.run") as git:
    prior={"2026-12-11":{}}
    def claim(w):
        return weekly.reserve_news(w,prior,"2026-12-18")
    assert not claim("2026-12-11") and not claim("2026-12-25")
    git.assert_not_called()
    from types import SimpleNamespace
    git.side_effect=[SimpleNamespace(returncode=c) for c in [2,0,0,128,2,1]]
    assert claim("2026-12-18")
    assert not claim("2026-12-18")
    assert not claim("2026-12-18")
    assert not claim("2026-12-18")
print("News reservation checks passed")
