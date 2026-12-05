import json
import os
import stat
import sys
import textwrap

import pytest

from s9_verify import (
    Check,
    Execution,
    VerificationRunner,
    checks_for_changes,
    detect_checks,
    run_checks,
)
from s9_verify.cli import main

PASSING_PY = {
    "calc.py": "def add(a, b):\n    return a + b\n",
    "tests/test_calc.py": "from calc import add\n\n\ndef test_add():\n    assert add(1, 2) == 3\n",
    "pyproject.toml": '[tool.pytest.ini_options]\npythonpath = ["."]\n',
}

posix_only = pytest.mark.skipif(os.name == "nt", reason="uses shebang scripts")


def test_python_project_passes(make_project):
    root = make_project(PASSING_PY)
    report = run_checks(root, ["ruff", "pytest"])
    assert report.ok and report.status == "passed"
    ruff, pytest_ = report.results
    assert ruff.status == "passed" and ruff.summary == "no lint errors"
    assert pytest_.status == "passed" and pytest_.summary == "1 passed, 0 failed, 0 errors"
    assert pytest_.returncode == 0 and pytest_.duration_s >= 0
    json.dumps(report.to_dict())  # serialisable


def test_failing_test_reports_location_and_stacktrace(make_project):
    root = make_project({
        **PASSING_PY,
        "tests/test_calc.py": "from calc import add\n\n\ndef test_add():\n"
                              "    assert add(1, 2) == 4\n",
    })
    report = run_checks(root, ["pytest"])
    assert not report.ok and report.status == "failed"
    [result] = report.results
    assert result.status == "failed" and result.returncode == 1
    [failure] = result.failures
    assert failure.test == "tests.test_calc::test_add"
    assert (failure.file, failure.line) == ("tests/test_calc.py", 5)
    assert "assert 3 == 4" in failure.stacktrace


def test_lint_errors_are_structured(make_project):
    root = make_project({"mod.py": "import os\n\n\ndef f():\n    return undefined_name\n"})
    [result] = run_checks(root, ["ruff"]).results
    assert result.status == "failed"
    assert {(f.rule, f.file, f.line) for f in result.failures} == {
        ("F401", "mod.py", 1), ("F821", "mod.py", 5)
    }


def test_linters_are_narrowed_to_changed_files(make_project):
    root = make_project({"bad.py": "import os\n", "good.py": "x = 1\n"})
    [result] = run_checks(root, ["ruff"], changed_files=["good.py"]).results
    assert result.status == "passed"
    assert result.command[-1] == "good.py"


def test_no_tests_collected_is_skipped(make_project):
    root = make_project({"pytest.ini": "[pytest]\n", "calc.py": "x = 1\n"})
    [result] = run_checks(root, ["pytest"]).results
    assert result.status == "skipped" and result.ok


def test_collection_error_is_a_failure(make_project):
    root = make_project({"tests/test_bad.py": "import does_not_exist\n"})
    [result] = run_checks(root, ["pytest"]).results
    assert result.status == "failed"
    assert "does_not_exist" in result.failures[0].stacktrace


def _custom(name, argv, parse=lambda ctx, run: (None, "")):
    return {name: Check(name, lambda ctx: argv, parse)}


def test_timeout_kills_the_process(tmp_path):
    runner = VerificationRunner(
        tmp_path, timeout=0.5,
        registry=_custom("slow", [sys.executable, "-c", "import time; time.sleep(30)"]),
    )
    report = runner.run(["slow"])
    [result] = report.results
    assert result.status == "timeout" and report.status == "timeout"
    assert result.duration_s < 10
    assert "timed out" in result.failures[0].message


def test_missing_executable_is_an_error(tmp_path):
    runner = VerificationRunner(tmp_path, registry=_custom("ghost", ["definitely-not-a-tool-s9"]))
    [result] = runner.run(["ghost"]).results
    assert result.status == "error" and "not found" in result.summary


def test_unknown_check_is_an_error(tmp_path):
    [result] = run_checks(tmp_path, ["bogus"]).results
    assert result.status == "error" and not result.ok


def test_crash_without_parsable_output_extracts_traceback(tmp_path):
    runner = VerificationRunner(tmp_path, registry=_custom(
        "crash", [sys.executable, "-c", "print('starting'); 1/0"]))
    [result] = runner.run(["crash"]).results
    assert result.status == "failed" and result.returncode == 1
    assert result.summary == "exited with code 1"
    [failure] = result.failures
    assert failure.message == "ZeroDivisionError: division by zero"
    assert failure.stacktrace.startswith("Traceback")


def test_custom_parser_receives_execution(tmp_path):
    seen = {}

    def parse(ctx, run: Execution):
        seen["stdout"] = run.stdout
        return [], "custom ok"

    runner = VerificationRunner(tmp_path, registry=_custom(
        "echo", [sys.executable, "-c", "print('hi')"], parse))
    [result] = runner.run(["echo"]).results
    assert result.status == "passed" and result.summary == "custom ok"
    assert seen["stdout"].strip() == "hi"


def _fake_bin(root, name, script):
    path = root / "node_modules" / ".bin" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"#!{sys.executable}\n" + textwrap.dedent(script))
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


@posix_only
def test_eslint_uses_local_binary_and_parses_json(make_project):
    root = make_project({"package.json": '{"devDependencies": {"eslint": "^9"}}',
                         "src/App.tsx": "export const x = 1;\n"})
    _fake_bin(root, "eslint", f"""
        import json, sys
        print(json.dumps([{{"filePath": "{root}/src/App.tsx", "messages": [
            {{"ruleId": "no-undef", "severity": 2, "message": "'y' is not defined",
              "line": 1, "column": 3}}]}}]))
        sys.exit(1)
    """)
    [result] = run_checks(root, ["eslint"], changed_files=["src/App.tsx"]).results
    assert result.command[0].endswith("node_modules/.bin/eslint")
    assert result.command[-1] == "src/App.tsx"
    assert result.status == "failed"
    [f] = result.failures
    assert (f.rule, f.file, f.line) == ("no-undef", "src/App.tsx", 1)


@posix_only
def test_vitest_reads_output_file(make_project):
    root = make_project({"package.json": '{"devDependencies": {"vitest": "^3"}}'})
    _fake_bin(root, "vitest", """
        import json, sys
        out = next(a.split("=", 1)[1] for a in sys.argv if a.startswith("--outputFile="))
        json.dump({"numTotalTests": 2, "numFailedTests": 0, "numPendingTests": 0,
                   "numTodoTests": 0, "testResults": [{"name": "a.test.ts",
                   "status": "passed", "assertionResults": []}]}, open(out, "w"))
    """)
    [result] = run_checks(root, ["vitest"]).results
    assert result.status == "passed" and result.summary == "2 passed, 0 failed"


def test_detect_checks(make_project):
    root = make_project({
        "package.json": '{"devDependencies": {"vitest": "^3", "eslint": "^9"}}',
        "app/tests/test_api.py": "def test_x():\n    pass\n",
        "node_modules/pkg/test_ignored.py": "",
    })
    assert detect_checks(root) == ["ruff", "eslint", "pytest", "vitest"]
    js_only = make_project({"package.json": '{"devDependencies": {"vitest": "^3"}}'}) / "js"
    js_only.mkdir()
    (js_only / "vitest.config.ts").write_text("export default {}\n")
    assert detect_checks(js_only) == ["vitest"]


def test_checks_for_changes(make_project):
    root = make_project({
        "package.json": '{"devDependencies": {"vitest": "^3", "eslint": "^9"}}',
        "tests/test_api.py": "def test_x():\n    pass\n",
    })
    assert checks_for_changes(root, ["src/api.py"]) == ["ruff", "pytest"]
    assert checks_for_changes(root, ["src/App.tsx"]) == ["eslint", "vitest"]
    assert checks_for_changes(root, ["README.md"]) == []
    assert checks_for_changes(root, ["package.json"]) == ["ruff", "eslint", "pytest", "vitest"]


def test_run_auto_detects_from_changed_files(make_project):
    root = make_project(PASSING_PY)
    report = run_checks(root, changed_files=["calc.py"])
    assert [r.check for r in report.results] == ["ruff", "pytest"]
    assert report.ok
    assert run_checks(root, changed_files=["notes.md"]).results == []


def test_cli_outputs_json_and_exit_code(make_project, capsys):
    root = make_project(PASSING_PY)
    assert main([str(root), "-c", "pytest", "--compact"]) == 0
    data = json.loads(capsys.readouterr().out)
    assert data["ok"] is True and data["results"][0]["check"] == "pytest"
    assert "stdout" not in data["results"][0]

    (root / "tests" / "test_calc.py").write_text("def test_fail():\n    assert False\n")
    assert main([str(root), "-c", "pytest"]) == 1
    data = json.loads(capsys.readouterr().out)
    assert data["status"] == "failed"
    assert data["results"][0]["failures"][0]["stacktrace"]
