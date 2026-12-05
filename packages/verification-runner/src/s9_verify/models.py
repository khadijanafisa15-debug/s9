from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Literal

Status = Literal["passed", "failed", "error", "timeout", "skipped"]


@dataclass
class Failure:
    """One lint violation or failing test."""

    message: str
    file: str | None = None
    line: int | None = None
    column: int | None = None
    rule: str | None = None
    test: str | None = None
    stacktrace: str | None = None


@dataclass
class CheckResult:
    check: str
    status: Status
    command: list[str]
    returncode: int | None = None
    duration_s: float = 0.0
    summary: str = ""
    failures: list[Failure] = field(default_factory=list)
    stdout: str = ""
    stderr: str = ""

    @property
    def ok(self) -> bool:
        return self.status in ("passed", "skipped")

    def to_dict(self) -> dict:
        return {**asdict(self), "ok": self.ok}


@dataclass
class VerificationReport:
    root: str
    results: list[CheckResult]
    duration_s: float = 0.0

    @property
    def ok(self) -> bool:
        return all(r.ok for r in self.results)

    @property
    def status(self) -> Status:
        if any(r.status == "error" for r in self.results):
            return "error"
        if any(r.status == "timeout" for r in self.results):
            return "timeout"
        return "passed" if self.ok else "failed"

    def to_dict(self) -> dict:
        return {
            "ok": self.ok,
            "status": self.status,
            "root": self.root,
            "duration_s": self.duration_s,
            "results": [r.to_dict() for r in self.results],
        }
