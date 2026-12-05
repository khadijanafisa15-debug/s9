import json
import os

import pytest

from s9_indexer import ProjectIndex
from s9_indexer.cli import main


@pytest.fixture
def project(tmp_path):
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "user_service.py").write_text(
        "class UserService:\n    def get_user(self, uid):\n        return uid\n\n"
        "def load_users():\n    return []\n"
    )
    (tmp_path / "src" / "api.ts").write_text(
        "import { load } from './db';\nexport function getUser(id: string) { return load(id); }\n"
    )
    (tmp_path / "src" / "App.tsx").write_text("export function App() { return <main />; }\n")
    (tmp_path / "node_modules" / "dep").mkdir(parents=True)
    (tmp_path / "node_modules" / "dep" / "index.ts").write_text("export function hidden() {}\n")
    (tmp_path / "README.md").write_text("# not code\n")
    return tmp_path


def test_refresh_indexes_supported_files_and_skips_ignored(project):
    index = ProjectIndex(project)
    stats = index.refresh()
    assert stats.indexed == 3 and stats.skipped == 0 and stats.removed == 0
    assert sorted(index.files) == ["src/App.tsx", "src/api.ts", "src/user_service.py"]
    assert not index.find("hidden")


def test_refresh_is_incremental(project):
    index = ProjectIndex(project)
    index.refresh()
    assert index.refresh().indexed == 0

    target = project / "src" / "api.ts"
    target.write_text("export function getUser(id: string) { return id; }\n"
                      "export function deleteUser() {}\n")
    stats = index.refresh()
    assert stats.indexed == 1 and stats.skipped == 2
    assert index.find("deleteUser")[0].path == "src/api.ts"


def test_touch_without_content_change_reuses_symbols(project):
    index = ProjectIndex(project)
    index.refresh()
    target = project / "src" / "api.ts"
    st = target.stat()
    os.utime(target, ns=(st.st_atime_ns, st.st_mtime_ns + 10_000_000))
    assert index.refresh().indexed == 0


def test_refresh_drops_deleted_files(project):
    index = ProjectIndex(project)
    index.refresh()
    (project / "src" / "App.tsx").unlink()
    assert index.refresh().removed == 1
    assert "src/App.tsx" not in index.files


def test_find_matches_names_qualified_names_and_imports(project):
    index = ProjectIndex(project)
    index.refresh()
    assert [s.kind for s in index.find("UserService.get_user")] == ["method"]
    assert [s.kind for s in index.find("get_user")] == ["method"]
    assert [s.name for s in index.find("load", kind="import")] == ["./db"]
    assert index.find("UserService", kind="function") == []


def test_search_ranks_exact_then_prefix_then_substring(project):
    index = ProjectIndex(project)
    index.refresh()
    names = [h.symbol.name for h in index.search("getuser")]
    assert names[0] == "getUser"
    assert "get_user" not in names[:1]
    assert index.search("user")[0].symbol.name == "UserService"  # prefix + class bonus
    assert all(h.symbol.kind != "import" for h in index.search("load"))
    assert any(h.symbol.kind == "import" for h in index.search("load", include_imports=True))
    assert index.search("ldusr")[0].symbol.name == "load_users"  # fuzzy subsequence
    assert index.search("   ") == []
    assert len(index.search("u", limit=2)) == 2


def test_context_returns_source_snippets(project):
    index = ProjectIndex(project)
    index.refresh()
    ctx = index.context("UserService", limit=1)
    assert ctx.startswith("# src/user_service.py:1-3 (class UserService)")
    assert "def get_user" in ctx


def test_save_and_load_round_trip(project, tmp_path):
    cache = tmp_path / "cache.json"
    index = ProjectIndex(project)
    index.refresh()
    index.save(cache)

    loaded = ProjectIndex.load(project, cache)
    assert loaded.symbols == index.symbols
    assert loaded.refresh().indexed == 0


def test_load_tolerates_missing_or_corrupt_cache(project, tmp_path):
    assert ProjectIndex.load(project, tmp_path / "missing.json").files == {}
    bad = tmp_path / "bad.json"
    bad.write_text("{nope")
    assert ProjectIndex.load(project, bad).files == {}
    old = tmp_path / "old.json"
    old.write_text(json.dumps({"version": 0, "files": {}}))
    assert ProjectIndex.load(project, old).files == {}


def test_update_file_rejects_unsupported_types(project):
    with pytest.raises(ValueError):
        ProjectIndex(project).update_file("README.md")


def test_cli_lists_and_searches(project, capsys):
    assert main([str(project)]) == 0
    listing = json.loads(capsys.readouterr().out)
    assert listing["stats"]["indexed"] == 3
    assert (project / ".s9-index.json").exists()

    assert main([str(project), "getUser", "--kind", "function"]) == 0
    hits = json.loads(capsys.readouterr().out)
    assert hits[0]["name"] == "getUser" and hits[0]["path"] == "src/api.ts"
