# Agent Note: model-registry — catalog and install lifecycle for local models

Status: implemented

English | [中文](2026-10-26-model-registry.zh.md)

## Problem

The corporate closed-loop deployment (stage 1 spec, `docs/superpowers/specs/2026-10-26-corp-closed-loop-design.md`) needs a Settings panel where a user picks a model from the internal fileserver's `manifest.json`, downloads the GGUF with integrity verification, and sees the model in the existing model picker — without new code in the LLM layer and without a CLI dependency. The harness had no seam for install lifecycles: catalogs, downloads, and serving-engine state all had to come from somewhere, and "misconfiguration fails loud" (an unconfigured or broken source must render a named state, not an empty list) is a product requirement.

## Decision

A full capability seam (`dsh-model-registry` Service Definition + `dsh-model-registry-file` provider + `dsh-client-ui-model-registry` panel) over existing extension points only: settings (`installSection`/`mutate`), Typert Remote (`@Remote` methods plus the forwarded `model-registry/progress` event in `API_REMOTE_FORWARDED_EVENTS`), and the `settings.section` slot. The agent loop and `agent-loop` package are untouched.

### Ollama registration goes through its HTTP API, not the CLI

Install calls `POST /api/create` (streaming ndjson statuses to `success`), removal `DELETE /api/delete`, installed-state reads `GET /api/tags`. The spec named `ollama create --file`; the HTTP path produces the same engine state without a PATH dependency, subprocess wiring, or quoting hazards, and the fake engine in tests is one `node:http` handler. The manifest's `modelfile` body rides the create request verbatim beside the downloaded GGUF path.

### Model-picker appearance is a settings mutation, not LLM code

The provider mirrors each installed model into the `llm-pi-ai` user layer (`ctx.settings.mutate` path ops from the pure `pi-ai-sync.ts`): it creates the canonical `ollama` route (`api: openai-completions`, `baseURL: <engine>/v1`) when absent and maintains its own entries in the route's `models` array — never rewriting user-configured fields. `dsh-llm-pi-ai` already re-registers routes on settings changes and emits `llm/adapters-updated`, so the picker and the Models page refresh with zero new LLM-layer code (the "Plugins, not loop changes" rule holds constructively). A manifest entry that carries no `contextWindow` inherits pi-ai's model default; the manifest schema deliberately does not duplicate that knob.

### Empty states are part of the wire contract

`RegistryCatalogView` is a closed union — `ready`/`offline` (cache-served after a failed refresh)/`unconfigured` (empty `manifestUrl` with an actionable reason)/`invalid` (parse or transport reason) — so the panel renders a diagnosis instead of a blank list. Installs report `downloading` ticks (bytes + speed), then `verifying`, `registering`, and the runtime-attached terminal `done`/`failed`; the busy-guard serializes installs per model id on the Host.

### Node-22 local-build fixes this change carries

Two build-infra deviations, both no-ops on CI's Node 24 and required for local builds on Node 22 (below the `^22.19` engine floor this machine runs):

- `packages/client/tsdown.client.ts` resolves the repository root by walking up to the root-only `tsconfig.base.json` marker. The old `new URL('../..', import.meta.url)` derivation names `node_modules` when tsdown's `unrun` config loader inlines the preset into a temporary module (the loader Node 22 gets; Node 24 uses the native loader and never inlines). The split-face `packages/api/remotes` carries its own `tsconfig.host.json`, so that file is not a root marker.
- The same preset reads workspace manifests with plain `readdirSync` walks instead of `globSync('packages/*/*/package.json')`: inside the bundler's worker threads, Node versions before 22.19 return partial match sets on Windows, which surfaced as nondeterministic "no package declares the name" build failures. `unrun` also became an explicit root devDependency (tsdown's optional peer) so the Node-22 config loader can run at all.

## Verification

- Behavior suites: runtime busy-guard/progress (`model-registry/tests/runtime.spec.ts`), manifest validation, download engine (full/resume/checksum/space/200-restart), Ollama client, provider catalog states + install/remove + mirror (`model-registry-file/tests/provider.spec.ts` against `dsh-fileserver-mock` and a fake engine), store and section (`ui-model-registry/tests/*.client.spec.ts`, jsdom).
- Real-Ollama round trip (`tests/install.e2e.ts`) self-skips without `DSH_MODEL_REGISTRY_E2E=1` and a real engine; it stayed skipped here (no local Ollama) and needs one run on a provisioned host.
- Composition gates: `verify-cordis-config`, `verify-module-graph` (regenerated), `verify-runtime-closure`, and both build faces (`build:lib:host` generates the `typert.host`/`typert.remote-client` artifacts; `build:lib:client` bundles the panel) pass locally.
- Snapshot policy: increment 1 adds no model-visible input and no session event (progress rides a forwarded Cordis event, not the session log), so no recorded-session snapshot is required by the "Model-visible ⟺ logged" rule.

## Limitations and deferred work

- `installedVersion` is the engine digest, so `update-available` waits for a machine-readable build version in the manifest.
- Downloads land in the OS temp directory; a configurable destination and mid-flight cancel arrive with the corp bundle (increment 3).
- The catalog's `stale: false` field is reserved: background refresh is not in this increment.
- Manifest authentication is out of scope; network-level access control owns confidentiality.
