---
description: "Provider for ctx.modelRegistry: reads the internal fileserver's manifest.json, downloads GGUF files with SHA-256 verification and Range resume, registers models in a local Ollama over HTTP, and mirrors installs into the llm-pi-ai settings route."
kind: "package-reference"
---

# @deepseek-ai/dsh-model-registry-file

English | [中文](README.zh.md)

## Summary

Use `dsh-model-registry-file` to serve the Model-catalog panel from an internal fileserver: it reads the v1 `manifest.json`, joins each entry with the local Ollama's installed state, and answers `ctx.modelRegistry` catalog calls with explicit `unconfigured`/`invalid`/`offline` states. Installs download the GGUF with a running SHA-256 and HTTP-Range resume, register the model in Ollama over its HTTP API, and mirror it into the `llm-pi-ai` user layer so the model picker lists it without new LLM code. Removal deletes the engine model and the mirror entry.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the provider beside the seam; it registers one serving target and owns the `model-registry` settings namespace.

### When to choose it

Choose this provider when models come from an internal fileserver manifest and serve through a local Ollama. A closed-loop deployment pairs it with the model-registry seam and the Settings panel; without this provider the seam fails loud with `model-registry/not-configured`.

### Minimal configuration

```yaml
- name: '@deepseek-ai/dsh-model-registry'
- name: '@deepseek-ai/dsh-model-registry-file'
  config:
    manifestUrl: https://files.corp.local/models/manifest.json
```

| Field | Default | Meaning |
|---|---|---|
| `manifestUrl` | `''` | Internal fileserver manifest URL; empty leaves the panel `unconfigured` |
| `ollamaBaseUrl` | `http://127.0.0.1:11434` | Local Ollama HTTP base URL |
| `manifestCacheMs` | `300000` | Manifest cache lifetime in milliseconds |

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-model-registry-file) is the exhaustive source for every accepted field.

### Manifest v1

The manifest is one JSON document; every field is validated at the file boundary before any install touches the network. Each entry carries `id`, `name`, `version`, `ggufUrl` (http/https), `sha256` (64 lowercase hex), `sizeBytes` (positive integer), `modelfile`, and optional `description`/`minRamGb`. Duplicate ids and unknown versions are rejected with a reason the panel renders.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The provider splits cleanly by file: `manifest.ts` validates the document into `RegistryModelEntry` values; `download.ts` streams the GGUF to a temp path with a pre-flight free-space check, single-range resume, and a running hash that deletes the file on mismatch; `ollama.ts` speaks the engine's own HTTP API (`/api/tags`, `/api/create`, `/api/delete`) with no CLI binary; `pi-ai-sync.ts` is a pure function set computing `ctx.settings.mutate` path ops for the `llm-pi-ai` user layer; and `index.ts` wires them into one `ModelRegistryTarget` with a TTL-cached catalog. Catalog answers never throw for empty states: an unreachable fileserver with a warm cache answers `offline`, a broken manifest answers `invalid` with the parse reason, and an empty `manifestUrl` answers `unconfigured` — misconfiguration fails loud without a blank panel.

### Source map

| File | Role |
|---|---|
| [`src/manifest.ts`](src/manifest.ts) | Manifest v1 validation into installable entries |
| [`src/download.ts`](src/download.ts) | Streaming download: space check, resume, SHA-256, stable error codes |
| [`src/ollama.ts`](src/ollama.ts) | Ollama HTTP client: tags, streaming create, delete |
| [`src/pi-ai-sync.ts`](src/pi-ai-sync.ts) | Pure settings path ops for the `llm-pi-ai` mirror |
| [`src/index.ts`](src/index.ts) | Plugin body: settings namespace, catalog cache, install orchestration |
| — | No runtime invariant companion is published; the target is the only registrant of the seam in this generation and every owned relationship is asserted through the busy-guard and progress relay the seam owns. |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [dsh-model-registry](../model-registry/README.md) — the seam this provider registers into.
- [LLM package map](../README.md) — the llm group and each role.
- [Settings](../../settings/settings/README.md) — the installSection/mutate API the mirror writes through.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the `llm-pi-ai` user-layer mirror its installs write; the model picker and the adapter own every model-visible effect.

#### KV Cache effect

None; installs change which models exist locally, never the content or prefix of a model request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when the provider is incomplete on its own. They are current package constraints.

- **`installedVersion` is an engine digest** — the catalog cannot compare installed builds against manifest versions, so `update-available` is deferred until the manifest carries a machine-readable build version.
- **Downloads land in the OS temp directory** — a GGUF larger than the temp volume's free space fails before it starts; the destination is not configurable in this increment.
- **Single-range resume only** — multi-range requests and mirrored/parallel downloads are out of scope; a server that ignores `Range` restarts from zero.
- **No manifest authentication** — the manifest URL is plain HTTP(S); corporate-network access control owns confidentiality.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
