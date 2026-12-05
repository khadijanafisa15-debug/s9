"""``s9-index <root> [query]`` — index a project and print symbols or search results as JSON."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from .index import ProjectIndex


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="s9-index", description=__doc__)
    parser.add_argument("root", nargs="?", default=".")
    parser.add_argument("query", nargs="?", help="symbol name to search for")
    parser.add_argument("--kind", choices=["function", "method", "class", "interface", "type",
                                           "import"])
    parser.add_argument("--limit", type=int, default=20)
    parser.add_argument("--cache", help="path of the JSON cache (default: <root>/.s9-index.json)")
    args = parser.parse_args(argv)

    cache = Path(args.cache) if args.cache else Path(args.root) / ".s9-index.json"
    index = ProjectIndex.load(args.root, cache)
    stats = index.refresh()
    index.save(cache)

    if args.query:
        out = [{**h.symbol.to_dict(), "score": round(h.score, 2)}
               for h in index.search(args.query, kind=args.kind, limit=args.limit)]
    else:
        out = {"stats": stats.__dict__,
               "symbols": [s.to_dict() for s in index.symbols
                           if args.kind is None or s.kind == args.kind]}
    print(json.dumps(out, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
