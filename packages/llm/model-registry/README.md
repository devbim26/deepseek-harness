---
description: "Model-registry capability seam (ctx.modelRegistry): catalog reads and the install lifecycle (busy-guard, progress events) for downloadable local models, for composition authors and panel providers."
kind: "package-reference"
---

# @deepseek-ai/dsh-model-registry

English | [中文](README.zh.md)

## Summary

Use `dsh-model-registry` to offer a model catalog and local-model installs through one service: `ctx.modelRegistry.catalog()` answers the catalog with its empty states, while `install`/`remove` drive one registered serving target under a per-model busy-guard with `model-registry/progress` events. Choose it when a composition must let users download local models without tying the seam to a vendor; the shipped provider is `dsh-model-registry-file` (internal fileserver plus local Ollama). Without a registered provider, every call fails loud with `model-registry/not-configured`.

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

Mount the service beside one provider package; the Remote namespace `modelRegistry` then serves configuration surfaces.

### When to choose it

Choose this seam when a surface needs catalog reads or install control over downloadable local models and must stay vendor-neutral. Choose the provider package for the mechanism (which fileserver, which engine); a composition without either keeps working and every `ctx.modelRegistry` call rejects with `model-registry/not-configured`.

### Minimal configuration

```yaml
- name: '@deepseek-ai/dsh-model-registry'
- name: '@deepseek-ai/dsh-model-registry-file'
```

The service itself takes no configuration; the provider row owns `manifestUrl`, `ollamaBaseUrl`, and `manifestCacheMs` (see its README). Exactly one target is expected in this generation; a second registration is a composition error and throws at registration.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Service Definition owns lifecycle, not mechanics: a registered `ModelRegistryTarget` fetches catalogs and drives the serving engine, while the runtime serializes installs per model id (`model-registry/busy` on a repeat), attaches the model id to every progress tick it relays onto the `model-registry/progress` event, and emits the terminal `done`/`failed` tick itself. Registration is effect-based: a target registers with the calling fiber and a duplicate id is rejected at registration. The Remote namespace `modelRegistry` exposes `catalog`, `install`, and `remove` through `@Remote` methods; the failure vocabulary (`RemoteErrorDetailsMap`) names every empty state and failure the panel renders.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | `ModelRegistryRuntime`: target registry, busy-guard, progress relay, Remote methods |
| [`src/types.ts`](src/types.ts) | Client-safe vocabulary: catalog views, progress, the target contract, the cordis event, the Remote error taxonomy |
| — | No runtime invariant companion is published; the target map and install set are private to the single runtime instance, and the busy-guard and progress relay are exercised through behavior tests rather than independent observation. |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [dsh-model-registry-file](../model-registry-file/README.md) — the shipped fileserver-plus-Ollama provider.
- [dsh-client-ui-model-registry](../../client/ui-model-registry/README.md) — the Settings panel over this seam.
- [LLM package map](../README.md) — the llm group and each role.
- [Capability seam glossary entry](../../../docs/glossary.md) — the Service Definition / Provider / Consumer trio this package follows.

-----

<a id="model-experience"></a>
## Model Experience

None, as the install-lifecycle service registers no prompt, tool, or session event; an installed model reaches requests only through the `llm-pi-ai` route its provider mirrors.

#### KV Cache effect

None; the service never changes any model request or request prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when the seam is incomplete on its own. They are current package constraints.

- **One target per generation** — the runtime dispatches to the single registered target; a composition that needs a second source of models (a central GPU server) requires a design change, not just another registration.
- **Progress is process-wide** — every `model-registry/progress` tick reaches every listener of the emitting context; there is no per-session or per-caller filtering.
- **No update detection** — the catalog carries installed digests, not comparable build versions, so `update-available` is deferred (see the corp stage 1 Agent Note).

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
