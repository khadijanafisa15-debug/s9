"""Turn tool-specific machine-readable output into :class:`Failure` lists."""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from .models import Failure

ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


def strip_ansi(text: str) -> str:
    return ANSI.sub("", text)


def _rel(path: str | None, root: Path | None) -> str | None:
    if not path or root is None:
        return path
    try:
        return Path(path).resolve().relative_to(root.resolve()).as_posix()
    except ValueError:
        return path


def _load_json(text: str):
    text = text.strip()
    if not text:
        return None
    try:
        return json.loads(text)
    except ValueError:
        # tolerate banner lines before the JSON payload
        start = min((i for i in (text.find("["), text.find("{")) if i >= 0), default=-1)
        if start <= 0:
            return None
        try:
            return json.loads(text[start:])
        except ValueError:
            return None


def parse_ruff(output: str, root: Path | None = None) -> list[Failure] | None:
    """``ruff check --output-format=json``."""
    data = _load_json(output)
    if not isinstance(data, list):
        return None
    return [
        Failure(
            message=item.get("message", ""),
            file=_rel(item.get("filename"), root),
            line=(item.get("location") or {}).get("row"),
            column=(item.get("location") or {}).get("column"),
            rule=item.get("code"),
        )
        for item in data
    ]


def parse_eslint(output: str, root: Path | None = None) -> list[Failure] | None:
    """``eslint --format json``. Only severity-2 (error) messages count as failures."""
    data = _load_json(output)
    if not isinstance(data, list):
        return None
    failures = []
    for file in data:
        for msg in file.get("messages", []):
            if msg.get("severity", 2) < 2:
                continue
            failures.append(Failure(
                message=msg.get("message", ""),
                file=_rel(file.get("filePath"), root),
                line=msg.get("line"),
                column=msg.get("column"),
                rule=msg.get("ruleId"),
            ))
    return failures


_PY_LOCATION = re.compile(r'^(?P<file>[^\s:"]+\.py):(?P<line>\d+):', re.M)


def parse_junit(xml_text: str, root: Path | None = None) -> list[Failure] | None:
    """JUnit XML as written by ``pytest --junitxml``."""
    if not xml_text.strip():
        return None
    try:
        tree = ET.fromstring(xml_text)
    except ET.ParseError:
        return None
    failures = []
    for case in tree.iter("testcase"):
        for tag in ("failure", "error"):
            node = case.find(tag)
            if node is None:
                continue
            trace = (node.text or "").strip()
            locations = _PY_LOCATION.findall(trace)
            file, line = (locations[-1] if locations else (case.get("file"), case.get("line")))
            classname = case.get("classname", "")
            name = case.get("name", "")
            failures.append(Failure(
                message=node.get("message") or (trace.splitlines() or [tag])[-1],
                file=_rel(file, root) if file else None,
                line=int(line) if line else None,
                test=f"{classname}::{name}" if classname else name,
                rule=tag,
                stacktrace=trace or None,
            ))
    return failures


def junit_counts(xml_text: str) -> dict[str, int]:
    try:
        tree = ET.fromstring(xml_text)
    except ET.ParseError:
        return {}
    suites = [tree] if tree.tag == "testsuite" else list(tree.iter("testsuite"))
    keys = ("tests", "failures", "errors", "skipped")
    return {k: sum(int(s.get(k, 0) or 0) for s in suites) for k in keys}


def parse_vitest(output: str, root: Path | None = None) -> list[Failure] | None:
    """``vitest run --reporter=json`` (Jest-compatible JSON)."""
    data = _load_json(output)
    if not isinstance(data, dict) or "testResults" not in data:
        return None
    failures = []
    for suite in data["testResults"]:
        file = _rel(suite.get("name"), root)
        failed_tests = [t for t in suite.get("assertionResults", []) if t.get("status") == "failed"]
        for test in failed_tests:
            messages = [strip_ansi(m) for m in test.get("failureMessages", [])]
            trace = "\n".join(messages).strip()
            loc = test.get("location") or {}
            failures.append(Failure(
                message=(trace.splitlines() or ["test failed"])[0],
                file=file,
                line=loc.get("line"),
                column=loc.get("column"),
                test=" > ".join([*test.get("ancestorTitles", []), test.get("title", "")]).strip(),
                stacktrace=trace or None,
            ))
        if suite.get("status") == "failed" and not failed_tests:
            message = strip_ansi(suite.get("message", "")).strip() or "test file failed to run"
            failures.append(Failure(message=message.splitlines()[0], file=file,
                                    stacktrace=message))
    return failures


def vitest_counts(output: str) -> dict[str, int]:
    data = _load_json(output)
    if not isinstance(data, dict):
        return {}
    return {
        "tests": data.get("numTotalTests", 0),
        "failures": data.get("numFailedTests", 0),
        "skipped": data.get("numPendingTests", 0) + data.get("numTodoTests", 0),
    }


def extract_traceback(text: str) -> str | None:
    """Best-effort: the last Python traceback (with its final exception line) in ``text``."""
    text = strip_ansi(text)
    idx = text.rfind("Traceback (most recent call last):")
    if idx < 0:
        return None
    tail = text[idx:].splitlines()
    out = [tail[0]]
    for line in tail[1:]:
        out.append(line)
        if line and not line.startswith((" ", "\t")):
            break
    return "\n".join(out)
