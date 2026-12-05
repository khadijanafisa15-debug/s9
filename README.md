# S9 — prompt-to-app builder that runs 100% in your browser

S9 turns a prompt into a working React + TypeScript + Tailwind app. Code generation, type-checking, bundling and the live preview all happen client-side: no build servers, no backend compute.

```
apps/web-studio            React + Vite split-pane studio (chat · code/diff · live preview, export, Pro)
packages/wasm-sandbox      In-browser TypeScript compiler + esbuild-wasm bundler, WebContainer runtime, preview HTML
packages/self-healing-agent  Ollama / OpenAI / Anthropic / Gemini providers + verify-and-repair loop
```

## Quick start

```sh
pnpm install
pnpm dev          # http://localhost:5173
pnpm test         # unit tests for every package
pnpm typecheck
pnpm build
```

Requires Node ≥ 22.18 and pnpm 9.

### Models

- **Ollama (default, local)**: `OLLAMA_ORIGINS="http://localhost:5173" ollama serve` then `ollama pull qwen2.5-coder:7b`.
- **Bring your own key**: OpenAI, Anthropic or Gemini. Keys are kept in `localStorage` and sent only to that provider's API.

## How a prompt becomes a preview

1. The agent sends the prompt + current files to the model, which answers with `<s9-file path="…">` blocks.
2. The candidate project is type-checked (TypeScript compiler API, in a Web Worker) and bundled (esbuild-wasm).
3. The build is booted in a hidden sandboxed iframe to catch runtime errors.
4. Any compiler/bundler/runtime diagnostics are fed back to the model, which retries (up to *N* attempts, configurable).
5. Only a verified build replaces the visible preview. Runtime errors raised later in the preview can be auto-fixed with one click.

The optional **WebContainer** runtime (Settings → Sandbox runtime) runs `npm install`, `tsc --noEmit`, `vite build` and the Vite dev server inside the browser. It needs cross-origin isolation, which the dev/preview servers enable (`COOP: same-origin`, `COEP: credentialless`); production hosts must send the same headers.

## Share & export

The **Built with S9 · Share** button offers:

| Feature | Free | Pro |
| --- | --- | --- |
| Share link (project compressed into the URL fragment) | ✓ | ✓ |
| Single-file HTML / Vite project ZIP | ✓ (with “Built with S9” badge) | ✓ |
| White-label (remove badge) | | ✓ |
| Custom domain export (CNAME, Netlify, Vercel, GitHub Pages workflow) | | ✓ |
| Push to GitHub (Git Data API, straight from the browser) | | ✓ |

### Polar.sh licensing

Pro is unlocked with a [Polar](https://polar.sh) license key, using the public customer-portal endpoints (`/v1/customer-portal/license-keys/activate|validate|deactivate`), so no secret is shipped to the browser. Configure `apps/web-studio/.env` (see `.env.example`):

```sh
VITE_POLAR_ORGANIZATION_ID=org_…
VITE_POLAR_API_URL=https://api.polar.sh   # https://sandbox-api.polar.sh for testing
VITE_POLAR_CHECKOUT_URL=https://buy.polar.sh/…
VITE_POLAR_BENEFIT_ID=                      # optional: require a specific license-key benefit
VITE_POLAR_ACTIVATIONS=true                 # false if the benefit has no activation limit
```

Keys are re-validated daily and keep working offline for 7 days. Client-side gating is a convenience, not DRM: anyone can patch a static bundle.

## Legacy packages

`apps/editor-shell` and the Python packages (`packages/ast-indexer`, `agent-core`, `sandbox-runner`) are the earlier prototype; run their tests with `pnpm test:python`.
