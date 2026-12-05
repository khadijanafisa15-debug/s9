# S9

A pnpm monorepo with three independent packages for an AI-assisted code editor.

| Package | Language | What it does |
| --- | --- | --- |
| [`apps/editor-shell`](apps/editor-shell) | TypeScript, React, Vite | Editor UI: file tree, code editor, and a sidebar for reviewing AI diffs and verification logs |
| [`packages/ast-indexer`](packages/ast-indexer) | Python, tree-sitter | Parses TypeScript/TSX and Python into functions, classes, methods, and imports, and keeps an incremental index for fast context lookup |
| [`packages/verification-runner`](packages/verification-runner) | Python | Runs ruff, eslint, pytest, and vitest after edits and returns structured pass/fail results with stack traces |

The packages don't import each other. They share data only through JSON: the editor shell can import the report printed by `s9-verify`.

## Requirements

- Node.js 20.19 or newer, and pnpm 9 (`corepack enable`)
- Python 3.10 or newer

## Setup

```sh
pnpm install          # JS dependencies for every workspace package
pnpm setup:py         # upgrades pip (editable installs need PEP 660), then pip install -e both Python packages with [dev] extras
```

Use a virtualenv if you like: `python3 -m venv .venv && source .venv/bin/activate` before running `pnpm setup:py`.

## Commands

| Command | What it runs |
| --- | --- |
| `pnpm dev` | Editor shell at http://localhost:5173 |
| `pnpm test` | All unit tests (vitest + pytest), package by package |
| `pnpm test:js` / `pnpm test:py` | Only the JS tests / only the Python tests |
| `pnpm lint` | eslint (editor shell) and ruff (Python packages) |
| `pnpm typecheck` | `tsc` for the editor shell |
| `pnpm build` | Production build of the editor shell |

Each Python package also works standalone: `cd packages/ast-indexer && python3 -m pytest`.

## Packages

### editor-shell

- **Explorer**: folder tree with collapse/expand, unsaved-change dots, and an `AI` badge on files with pending edits.
- **Editor**: lightweight textarea editor with line numbers. Tab inserts two spaces; Ctrl/Cmd+S saves.
- **AI diffs tab**: unified diff per file with Apply and Reject buttons. Apply checks each file's `before` content first. If you've edited the file since the diff was generated, the proposal is marked as a conflict instead of overwriting your edit.
- **Verification tab**: overall status and one entry per check. Failures show `file:line` links, the rule or test ID, and a collapsible stack trace. **Import report…** loads a JSON report from `s9-verify`.

It starts with sample data from `src/sample.ts`. `App` also accepts `files`, `proposals`, and `report` props.

### ast-indexer

```python
from s9_indexer import ProjectIndex, extract_symbols

extract_symbols("def f(x): ...", "python")   # [Symbol(kind='function', name='f', ...)]

index = ProjectIndex("path/to/repo")
index.refresh()                       # parses only new or changed files
index.search("getUser")               # ranks exact > prefix > substring > fuzzy matches
print(index.context("UserService"))   # source snippets ready for an LLM prompt
index.save(".s9-index.json")
```

From the command line: `s9-index <root> [query] [--kind function|method|class|interface|type|import]`.

### verification-runner

```python
from s9_verify import run_checks

report = run_checks("path/to/repo", changed_files=["src/api.py"])  # picks ruff + pytest
report.ok, report.status           # True/False, "passed" | "failed" | "error" | "timeout"
report.to_dict()                   # JSON-serialisable; failures include file, line, rule/test, stacktrace
```

- It detects which checks apply from config files and dependencies: `pyproject.toml`, `ruff.toml`, `test_*.py`, `eslint.config.*`, and `vitest` in `package.json`.
- Linters run only on the changed files. Test suites run in full.
- It reads each tool's machine-readable output: ruff and eslint JSON, pytest JUnit XML, and the vitest JSON reporter.
- Timeouts kill the whole process group.
- A missing tool or a crash comes back as a structured `error` or `failed` result instead of an exception.

From the command line: `s9-verify [root] [-c ruff -c pytest] [--changed FILE ...] [--timeout 300] [--compact]`. It exits with 0 when every check passes.
