"""Run project linters and test suites as subprocesses and collect structured results."""

from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from . import parsers
from .models import CheckResult, Failure, Status, VerificationReport

PY_EXTS = (".py", ".pyi")
JS_EXTS = (".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts")
CONFIG_FILES = {"package.json", "pyproject.toml", "setup.cfg", "pytest.ini", "tox.ini",
                "ruff.toml", ".ruff.toml", "tsconfig.json", "conftest.py"}
IGNORED_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build",
                ".pytest_cache", ".ruff_cache", ".mypy_cache"}
MAX_OUTPUT = 20_000


@dataclass
class Context:
    root: Path
    files: list[str] | None
    """Changed files relevant to this check (``None`` = whole project)."""
    artifacts: Path
    python: str


@dataclass
class Execution:
    returncode: int
    stdout: str
    stderr: str


ParseResult = tuple[list[Failure] | None, str]


@dataclass(frozen=True)
class Check:
    """A runnable verification step.

    ``build`` returns the argv; ``parse`` turns the finished process into failures (``None`` if
    the output could not be understood) plus a one-line summary.
    """

    name: str
    build: Callable[[Context], list[str]]
    parse: Callable[[Context, Execution], ParseResult]
    detect: Callable[[Path], bool] = lambda root: True
    extensions: tuple[str, ...] = ()
    skip_returncodes: frozenset[int] = frozenset()
    narrow_to_files: bool = False
    """Pass changed files to the tool instead of checking the whole project."""


# -- helpers -----------------------------------------------------------------------------------


def iter_project_files(root: Path, exts: Iterable[str]) -> Iterable[Path]:
    exts = tuple(exts)
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in IGNORED_DIRS]
        for name in filenames:
            if name.endswith(exts):
                yield Path(dirpath, name)


def _has_files(root: Path, exts: Iterable[str], predicate=lambda p: True) -> bool:
    return any(predicate(p) for p in iter_project_files(root, exts))


def _package_json(root: Path) -> dict:
    try:
        return json.loads((root / "package.json").read_text())
    except (OSError, ValueError):
        return {}


def _has_node_dep(root: Path, name: str) -> bool:
    pkg = _package_json(root)
    return any(name in (pkg.get(k) or {}) for k in ("dependencies", "devDependencies"))


def _any_exists(root: Path, patterns: Iterable[str]) -> bool:
    return any(next(root.glob(p), None) is not None for p in patterns)


def _pyproject_has(root: Path, table: str) -> bool:
    try:
        return f"[{table}" in (root / "pyproject.toml").read_text()
    except OSError:
        return False


def node_bin(root: Path, tool: str) -> list[str]:
    """Prefer the project's local binary; fall back to ``npx --no-install``."""
    for directory in (root, *root.parents):
        local = directory / "node_modules" / ".bin" / tool
        if os.name == "nt" and (local.with_suffix(".cmd")).exists():
            return [str(local.with_suffix(".cmd"))]
        if local.exists():
            return [str(local)]
    return ["npx", "--no-install", tool]


def _generic_failure(ctx: Context, run: Execution, fallback: str) -> list[Failure]:
    output = parsers.strip_ansi(f"{run.stdout}\n{run.stderr}").strip()
    trace = parsers.extract_traceback(output) or output[-4000:] or None
    lines = [ln for ln in (trace or "").splitlines() if ln.strip()]
    return [Failure(message=lines[-1] if lines else fallback, stacktrace=trace)]


# -- built-in checks ------------------------------------------------------------------------


def _ruff_build(ctx: Context) -> list[str]:
    exe = [shutil.which("ruff")] if shutil.which("ruff") else [ctx.python, "-m", "ruff"]
    return [*exe, "check", "--output-format=json", "--no-fix", *(ctx.files or ["."])]


def _ruff_parse(ctx: Context, run: Execution) -> ParseResult:
    failures = parsers.parse_ruff(run.stdout, ctx.root)
    if failures is None:
        return None, "ruff produced no JSON output"
    return failures, f"{len(failures)} lint error(s)" if failures else "no lint errors"


def _eslint_build(ctx: Context) -> list[str]:
    return [*node_bin(ctx.root, "eslint"), "--format", "json", *(ctx.files or ["."])]


def _eslint_parse(ctx: Context, run: Execution) -> ParseResult:
    failures = parsers.parse_eslint(run.stdout, ctx.root)
    if failures is None:
        return None, "eslint produced no JSON output"
    return failures, f"{len(failures)} lint error(s)" if failures else "no lint errors"


def _pytest_build(ctx: Context) -> list[str]:
    xml = ctx.artifacts / "pytest.xml"
    return [ctx.python, "-m", "pytest", "-q", "--tb=long", "-p", "no:cacheprovider",
            f"--junitxml={xml}"]


def _pytest_parse(ctx: Context, run: Execution) -> ParseResult:
    xml_path = ctx.artifacts / "pytest.xml"
    text = xml_path.read_text() if xml_path.exists() else ""
    failures = parsers.parse_junit(text, ctx.root)
    if failures is None:
        return None, "pytest did not produce a report"
    c = parsers.junit_counts(text)
    passed = c.get("tests", 0) - c.get("failures", 0) - c.get("errors", 0) - c.get("skipped", 0)
    summary = f"{passed} passed, {c.get('failures', 0)} failed, {c.get('errors', 0)} errors"
    if c.get("skipped"):
        summary += f", {c['skipped']} skipped"
    return failures, summary


def _vitest_build(ctx: Context) -> list[str]:
    out = ctx.artifacts / "vitest.json"
    return [*node_bin(ctx.root, "vitest"), "run", "--reporter=json", f"--outputFile={out}"]


def _vitest_parse(ctx: Context, run: Execution) -> ParseResult:
    out = ctx.artifacts / "vitest.json"
    text = out.read_text() if out.exists() else run.stdout
    failures = parsers.parse_vitest(text, ctx.root)
    if failures is None:
        return None, "vitest did not produce a report"
    c = parsers.vitest_counts(text)
    passed = c.get("tests", 0) - c.get("failures", 0) - c.get("skipped", 0)
    return failures, f"{passed} passed, {c.get('failures', 0)} failed"


def _detect_ruff(root: Path) -> bool:
    return (_any_exists(root, ["ruff.toml", ".ruff.toml"]) or _pyproject_has(root, "tool.ruff")
            or _has_files(root, PY_EXTS))


def _detect_pytest(root: Path) -> bool:
    if _any_exists(root, ["pytest.ini", "conftest.py"]) or _pyproject_has(root,
                                                                          "tool.pytest"):
        return True
    return _has_files(root, (".py",), lambda p: p.name.startswith("test_")
                      or p.name.endswith("_test.py"))


def _detect_eslint(root: Path) -> bool:
    return _any_exists(root, ["eslint.config.*", ".eslintrc*"]) or _has_node_dep(root, "eslint")


def _detect_vitest(root: Path) -> bool:
    return _any_exists(root, ["vitest.config.*", "vitest.workspace.*"]) or _has_node_dep(
        root, "vitest")


BUILTIN_CHECKS: dict[str, Check] = {
    "ruff": Check("ruff", _ruff_build, _ruff_parse, _detect_ruff, PY_EXTS, narrow_to_files=True),
    "eslint": Check("eslint", _eslint_build, _eslint_parse, _detect_eslint, JS_EXTS,
                    narrow_to_files=True),
    "pytest": Check("pytest", _pytest_build, _pytest_parse, _detect_pytest, PY_EXTS,
                    skip_returncodes=frozenset({5})),  # 5 = no tests collected
    "vitest": Check("vitest", _vitest_build, _vitest_parse, _detect_vitest, JS_EXTS),
}
"""Lint first, then tests — the order checks run in."""


# -- selection --------------------------------------------------------------------------------


def detect_checks(root: str | os.PathLike[str],
                  registry: Mapping[str, Check] = BUILTIN_CHECKS) -> list[str]:
    """Checks that apply to the project at ``root``."""
    path = Path(root)
    return [name for name, check in registry.items() if check.detect(path)]


def checks_for_changes(root: str | os.PathLike[str], changed_files: Sequence[str],
                       registry: Mapping[str, Check] = BUILTIN_CHECKS) -> list[str]:
    """Detected checks that are affected by ``changed_files``.

    Edits to shared config (``package.json``, ``pyproject.toml``…) re-run everything.
    """
    detected = detect_checks(root, registry)
    if any(Path(f).name in CONFIG_FILES for f in changed_files):
        return detected
    return [name for name in detected
            if any(str(f).endswith(registry[name].extensions) for f in changed_files)]


# -- execution --------------------------------------------------------------------------------


def _tail(text: str) -> str:
    return text if len(text) <= MAX_OUTPUT else "…(truncated)…\n" + text[-MAX_OUTPUT:]


def _execute(cmd: list[str], cwd: Path, timeout: float, env: Mapping[str, str]) -> Execution:
    """Run ``cmd``; on timeout kill the whole process group and raise TimeoutExpired."""
    kwargs: dict = {"start_new_session": True} if os.name != "nt" else {}
    with subprocess.Popen(cmd, cwd=cwd, env=dict(env), stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True, errors="replace",
                          **kwargs) as proc:
        try:
            out, err = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            if os.name != "nt":
                os.killpg(proc.pid, signal.SIGKILL)
            else:
                proc.kill()
            out, err = proc.communicate()
            raise subprocess.TimeoutExpired(cmd, timeout, out, err) from None
        return Execution(proc.returncode, out, err)


@dataclass
class VerificationRunner:
    root: str | os.PathLike[str]
    timeout: float = 300.0
    python: str = sys.executable
    env: Mapping[str, str] = field(default_factory=dict)
    registry: Mapping[str, Check] = field(default_factory=lambda: dict(BUILTIN_CHECKS))

    def run(self, checks: Sequence[str] | None = None,
            changed_files: Sequence[str] | None = None) -> VerificationReport:
        """Run ``checks`` (default: auto-detected, narrowed to ``changed_files`` if given)."""
        root = Path(self.root).resolve()
        if checks is None:
            checks = (checks_for_changes(root, changed_files, self.registry)
                      if changed_files is not None else detect_checks(root, self.registry))
        started = time.perf_counter()
        with tempfile.TemporaryDirectory(prefix="s9-verify-") as tmp:
            results = [self.run_check(name, root, Path(tmp), changed_files) for name in checks]
        return VerificationReport(str(root), results, round(time.perf_counter() - started, 3))

    def run_check(self, name: str, root: Path, artifacts: Path,
                  changed_files: Sequence[str] | None = None) -> CheckResult:
        check = self.registry.get(name)
        if check is None:
            return CheckResult(name, "error", [], summary=f"unknown check {name!r}",
                               failures=[Failure(message=f"unknown check {name!r}")])
        files = None
        if check.narrow_to_files and changed_files:
            files = [f for f in changed_files
                     if f.endswith(check.extensions) and (root / f).exists()] or None
        ctx = Context(root, files, artifacts, self.python)
        cmd = check.build(ctx)
        env = {**os.environ, "NO_COLOR": "1", "FORCE_COLOR": "0", "CI": "1", **self.env}
        env.pop("PYTEST_ADDOPTS", None)
        started = time.perf_counter()

        def result(status: Status, **kw) -> CheckResult:
            return CheckResult(name, status, cmd,
                               duration_s=round(time.perf_counter() - started, 3), **kw)

        try:
            run = _execute(cmd, root, self.timeout, env)
        except FileNotFoundError as exc:
            msg = f"executable not found: {cmd[0]}"
            return result("error", summary=msg, failures=[Failure(message=msg)],
                          stderr=str(exc))
        except subprocess.TimeoutExpired as exc:
            msg = f"timed out after {self.timeout:g}s"
            out = exc.stdout or ""
            err = exc.stderr or ""
            return result("timeout", summary=msg, stdout=_tail(out), stderr=_tail(err),
                          failures=[Failure(message=msg, stacktrace=parsers.extract_traceback(
                              f"{out}\n{err}"))])

        streams = {"returncode": run.returncode, "stdout": _tail(run.stdout),
                   "stderr": _tail(run.stderr)}
        if run.returncode in check.skip_returncodes:
            return result("skipped", summary="nothing to run", **streams)
        failures, summary = check.parse(ctx, run)
        if run.returncode == 0:
            return result("passed", summary=summary, failures=[], **streams)
        if "No module named" in run.stderr and not failures:
            missing = run.stderr.strip().splitlines()[-1]
            return result("error", summary=missing, failures=[Failure(message=missing)],
                          **streams)
        if not failures:
            if failures is None:
                summary = f"exited with code {run.returncode}"
            failures = _generic_failure(ctx, run, f"{name} exited with code {run.returncode}")
        return result("failed", summary=summary, failures=failures, **streams)


def run_checks(root: str | os.PathLike[str], checks: Sequence[str] | None = None,
               changed_files: Sequence[str] | None = None, **options) -> VerificationReport:
    """Convenience wrapper around :class:`VerificationRunner`."""
    return VerificationRunner(root, **options).run(checks, changed_files)
