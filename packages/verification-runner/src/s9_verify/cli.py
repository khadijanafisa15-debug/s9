"""``s9-verify`` — run linters/tests and print a JSON verification report.

Exit status: 0 when every check passed (or was skipped), 1 otherwise.
"""

from __future__ import annotations

import argparse
import json

from .runner import BUILTIN_CHECKS, run_checks


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="s9-verify", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("root", nargs="?", default=".")
    parser.add_argument("-c", "--check", action="append", choices=sorted(BUILTIN_CHECKS),
                        help="check to run (repeatable; default: auto-detect)")
    parser.add_argument("--changed", nargs="+", metavar="FILE",
                        help="only run checks affected by these edited files")
    parser.add_argument("--timeout", type=float, default=300.0, help="per-check timeout (s)")
    parser.add_argument("--compact", action="store_true", help="omit stdout/stderr")
    args = parser.parse_args(argv)

    report = run_checks(args.root, args.check, args.changed, timeout=args.timeout)
    data = report.to_dict()
    if args.compact:
        for result in data["results"]:
            result.pop("stdout")
            result.pop("stderr")
    print(json.dumps(data, indent=2))
    return 0 if report.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
