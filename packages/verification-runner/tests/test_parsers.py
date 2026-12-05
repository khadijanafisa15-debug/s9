import json
from pathlib import Path

from s9_verify import parsers

ROOT = Path("/work/app")


def test_parse_ruff():
    out = json.dumps([{
        "code": "F401", "message": "`os` imported but unused",
        "filename": "/work/app/src/mod.py", "location": {"row": 1, "column": 8},
    }])
    [f] = parsers.parse_ruff(out, ROOT)
    assert (f.rule, f.file, f.line, f.column) == ("F401", "src/mod.py", 1, 8)
    assert parsers.parse_ruff("[]") == []
    assert parsers.parse_ruff("error: not json") is None


def test_parse_eslint_counts_errors_only():
    out = json.dumps([{
        "filePath": "/work/app/src/App.tsx",
        "messages": [
            {"ruleId": "no-unused-vars", "severity": 2, "message": "'x' is unused",
             "line": 3, "column": 7},
            {"ruleId": "prefer-const", "severity": 1, "message": "use const", "line": 4},
        ],
    }])
    [f] = parsers.parse_eslint(out, ROOT)
    assert (f.rule, f.file, f.line, f.column) == ("no-unused-vars", "src/App.tsx", 3, 7)


def test_parse_json_tolerates_banner_lines():
    assert parsers.parse_eslint("Warning: something\n[]") == []
    assert parsers.parse_eslint("") is None


JUNIT = """<?xml version="1.0" encoding="utf-8"?>
<testsuites><testsuite name="pytest" errors="1" failures="1" skipped="1" tests="4">
  <testcase classname="tests.test_calc" name="test_ok" file="tests/test_calc.py" line="3"/>
  <testcase classname="tests.test_calc" name="test_add" file="tests/test_calc.py" line="6">
    <failure message="assert 3 == 4">def test_add():
&gt;       assert add(1, 2) == 4
E       assert 3 == 4

tests/test_calc.py:7: AssertionError</failure>
  </testcase>
  <testcase classname="tests.test_calc" name="test_skip"><skipped message="nope"/></testcase>
  <testcase classname="" name="tests.test_broken">
    <error message="collection failure">ImportError: boom</error>
  </testcase>
</testsuite></testsuites>"""


def test_parse_junit_failures_and_errors():
    failures = parsers.parse_junit(JUNIT)
    assert len(failures) == 2
    fail, err = failures
    assert fail.test == "tests.test_calc::test_add"
    assert (fail.file, fail.line, fail.message) == ("tests/test_calc.py", 7, "assert 3 == 4")
    assert "assert add(1, 2) == 4" in fail.stacktrace
    assert fail.rule == "failure"
    assert err.rule == "error" and err.test == "tests.test_broken"
    assert parsers.junit_counts(JUNIT) == {"tests": 4, "failures": 1, "errors": 1, "skipped": 1}
    assert parsers.parse_junit("<not-xml") is None
    assert parsers.parse_junit("") is None


VITEST = {
    "numTotalTests": 3, "numFailedTests": 1, "numPendingTests": 0, "numTodoTests": 0,
    "testResults": [
        {
            "name": "/work/app/src/math.test.ts", "status": "failed", "message": "",
            "assertionResults": [
                {"title": "adds", "ancestorTitles": ["math"], "status": "passed",
                 "failureMessages": []},
                {"title": "multiplies", "ancestorTitles": ["math"], "status": "failed",
                 "location": {"line": 9, "column": 5},
                 "failureMessages": ["\u001b[31mAssertionError: expected 6 to be 7\u001b[39m\n"
                                     "    at /work/app/src/math.test.ts:10:21"]},
            ],
        },
        {"name": "/work/app/src/broken.test.ts", "status": "failed",
         "message": "SyntaxError: Unexpected token", "assertionResults": []},
    ],
}


def test_parse_vitest():
    failures = parsers.parse_vitest(json.dumps(VITEST), ROOT)
    assert len(failures) == 2
    test, suite = failures
    assert test.test == "math > multiplies"
    assert test.message == "AssertionError: expected 6 to be 7"
    assert (test.file, test.line) == ("src/math.test.ts", 9)
    assert "math.test.ts:10:21" in test.stacktrace and "\u001b" not in test.stacktrace
    assert suite.file == "src/broken.test.ts" and suite.message.startswith("SyntaxError")
    assert parsers.vitest_counts(json.dumps(VITEST)) == {"tests": 3, "failures": 1, "skipped": 0}
    assert parsers.parse_vitest('{"other": 1}') is None


def test_extract_traceback():
    text = (
        "noise\nTraceback (most recent call last):\n"
        '  File "x.py", line 1, in <module>\n    1/0\n'
        "ZeroDivisionError: division by zero\nmore noise\n"
    )
    trace = parsers.extract_traceback(text)
    assert trace.startswith("Traceback")
    assert trace.endswith("ZeroDivisionError: division by zero")
    assert parsers.extract_traceback("all good") is None
