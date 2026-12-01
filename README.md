# S9 AI Code Editor

pnpm workspace starter with a React/Vite/Monaco IDE shell and Python AST indexer, agent service, and sandbox runner.

## Setup
```sh
pnpm install
python -m venv .venv
# Windows: .venv\\Scripts\\activate; macOS/Linux: source .venv/bin/activate
pip install -e packages/ast-indexer -e packages/agent-core -e packages/sandbox-runner
pnpm dev
```
Run API separately: `uvicorn s9_agent.main:app --reload --app-dir packages/agent-core/src`. Tests: `pnpm test`. Requires Node 20+, pnpm 9, Python 3.11+. Agent currently returns a not-configured response; provider adapters and sandbox integration are follow-up work. Do not execute untrusted code outside an isolated, resource-limited container.
