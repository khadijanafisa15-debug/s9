"""Incremental, on-disk symbol index for fast local context retrieval."""

from __future__ import annotations

import fnmatch
import hashlib
import json
import os
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

from .symbols import Symbol, SymbolKind, detect_language, extract_symbols

DEFAULT_IGNORES = (
    ".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build",
    ".pytest_cache", ".ruff_cache", ".mypy_cache", ".next", "coverage", ".s9-index*",
)
INDEX_VERSION = 1


@dataclass
class FileEntry:
    digest: str
    mtime_ns: int
    size: int
    symbols: list[Symbol] = field(default_factory=list)


@dataclass(frozen=True)
class SearchHit:
    symbol: Symbol
    score: float


@dataclass(frozen=True)
class IndexStats:
    indexed: int
    skipped: int
    removed: int


class ProjectIndex:
    """Maps project files to their structural symbols.

    Re-indexing is incremental: files whose size/mtime (or, failing that, content hash)
    are unchanged keep their cached symbols.
    """

    def __init__(self, root: str | os.PathLike[str], ignore: Iterable[str] = DEFAULT_IGNORES):
        self.root = Path(root).resolve()
        self.ignore = tuple(ignore)
        self.files: dict[str, FileEntry] = {}

    # -- building --------------------------------------------------------------

    def _ignored(self, rel_parts: tuple[str, ...]) -> bool:
        return any(fnmatch.fnmatch(part, pat) for part in rel_parts for pat in self.ignore)

    def iter_source_files(self) -> Iterable[Path]:
        for dirpath, dirnames, filenames in os.walk(self.root):
            rel_dir = Path(dirpath).relative_to(self.root).parts
            dirnames[:] = sorted(d for d in dirnames if not self._ignored(rel_dir + (d,)))
            for name in sorted(filenames):
                if detect_language(name) and not self._ignored((name,)):
                    yield Path(dirpath, name)

    def refresh(self) -> IndexStats:
        """Index new/changed files under ``root`` and drop deleted ones."""
        seen: set[str] = set()
        indexed = skipped = 0
        for file in self.iter_source_files():
            rel = file.relative_to(self.root).as_posix()
            seen.add(rel)
            if self.update_file(rel):
                indexed += 1
            else:
                skipped += 1
        removed = [rel for rel in self.files if rel not in seen]
        for rel in removed:
            del self.files[rel]
        return IndexStats(indexed, skipped, len(removed))

    def update_file(self, rel_path: str) -> bool:
        """(Re)index one file. Returns ``True`` if it was parsed, ``False`` if cached."""
        file = self.root / rel_path
        language = detect_language(file)
        if language is None:
            raise ValueError(f"unsupported file type: {rel_path}")
        if not file.is_file():
            self.files.pop(rel_path, None)
            return False
        stat = file.stat()
        cached = self.files.get(rel_path)
        if cached and cached.mtime_ns == stat.st_mtime_ns and cached.size == stat.st_size:
            return False
        data = file.read_bytes()
        digest = hashlib.sha1(data).hexdigest()
        if cached and cached.digest == digest:
            cached.mtime_ns, cached.size = stat.st_mtime_ns, stat.st_size
            return False
        symbols = extract_symbols(data, language, path=rel_path)
        self.files[rel_path] = FileEntry(digest, stat.st_mtime_ns, stat.st_size, symbols)
        return True

    def remove_file(self, rel_path: str) -> None:
        self.files.pop(rel_path, None)

    # -- querying --------------------------------------------------------------

    @property
    def symbols(self) -> list[Symbol]:
        return [s for path in sorted(self.files) for s in self.files[path].symbols]

    def symbols_in(self, rel_path: str) -> list[Symbol]:
        entry = self.files.get(rel_path)
        return list(entry.symbols) if entry else []

    def find(self, name: str, kind: SymbolKind | None = None) -> list[Symbol]:
        """Exact match on ``name`` or ``Parent.name``."""
        return [
            s for s in self.symbols
            if (s.name == name or s.qualified_name == name or name in s.names)
            and (kind is None or s.kind == kind)
        ]

    def search(
        self, query: str, kind: SymbolKind | None = None, limit: int = 20,
        include_imports: bool = False,
    ) -> list[SearchHit]:
        """Rank symbols by how well their name matches ``query`` (case-insensitive)."""
        q = query.strip().lower()
        if not q:
            return []
        hits: list[SearchHit] = []
        for sym in self.symbols:
            if kind is not None and sym.kind != kind:
                continue
            if kind is None and sym.kind == "import" and not include_imports:
                continue
            score = _score(q, sym)
            if score > 0:
                hits.append(SearchHit(sym, score))
        hits.sort(key=lambda h: (-h.score, h.symbol.path, h.symbol.start_line))
        return hits[:limit]

    def context(self, query: str, limit: int = 5, max_lines: int = 60) -> str:
        """Source snippets of the best matching symbols, ready to paste into an LLM prompt."""
        chunks = []
        for hit in self.search(query, limit=limit):
            sym = hit.symbol
            lines = (self.root / sym.path).read_text(errors="replace").splitlines()
            end = min(sym.end_line, sym.start_line + max_lines - 1)
            body = "\n".join(lines[sym.start_line - 1 : end])
            chunks.append(f"# {sym.path}:{sym.start_line}-{end} ({sym.kind} {sym.qualified_name})"
                          f"\n{body}")
        return "\n\n".join(chunks)

    # -- persistence -----------------------------------------------------------

    def to_dict(self) -> dict:
        return {
            "version": INDEX_VERSION,
            "files": {
                rel: {"digest": e.digest, "mtime_ns": e.mtime_ns, "size": e.size,
                      "symbols": [s.to_dict() for s in e.symbols]}
                for rel, e in sorted(self.files.items())
            },
        }

    def save(self, path: str | os.PathLike[str]) -> None:
        Path(path).write_text(json.dumps(self.to_dict()))

    @classmethod
    def load(cls, root: str | os.PathLike[str], path: str | os.PathLike[str],
             **kwargs) -> ProjectIndex:
        """Load a saved index; a missing, corrupt or outdated cache yields an empty index."""
        index = cls(root, **kwargs)
        try:
            data = json.loads(Path(path).read_text())
        except (OSError, ValueError):
            return index
        if data.get("version") != INDEX_VERSION:
            return index
        for rel, e in data.get("files", {}).items():
            index.files[rel] = FileEntry(
                e["digest"], e["mtime_ns"], e["size"],
                [Symbol.from_dict(s) for s in e["symbols"]],
            )
        return index


def _score(q: str, sym: Symbol) -> float:
    best = 0.0
    for candidate in (sym.name, sym.qualified_name, *sym.names):
        name = candidate.lower()
        if not name:
            continue
        if name == q:
            score = 100.0
        elif name.startswith(q):
            score = 75.0 + 10 * len(q) / len(name)
        elif q in name:
            score = 50.0 + 10 * len(q) / len(name)
        elif _is_subsequence(q, name):
            score = 20.0 + 10 * len(q) / len(name)
        else:
            continue
        best = max(best, score)
    if best and sym.kind in ("class", "interface"):
        best += 1
    return best


def _is_subsequence(q: str, name: str) -> bool:
    it = iter(name)
    return all(ch in it for ch in q)
