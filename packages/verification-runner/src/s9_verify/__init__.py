"""Structured verification (lint + tests) for edited projects."""

from .models import CheckResult, Failure, VerificationReport
from .runner import (
    BUILTIN_CHECKS,
    Check,
    Context,
    Execution,
    VerificationRunner,
    checks_for_changes,
    detect_checks,
    run_checks,
)

__all__ = [
    "BUILTIN_CHECKS",
    "Check",
    "CheckResult",
    "Context",
    "Execution",
    "Failure",
    "VerificationReport",
    "VerificationRunner",
    "checks_for_changes",
    "detect_checks",
    "run_checks",
]
