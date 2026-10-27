---
description: "Model-catalog settings section for the dsh web client: catalog cards over the modelRegistry Remote namespace with live download progress, for users installing local models."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-model-registry

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-model-registry` is the Model-catalog page of the dsh web client's settings: users see one card per catalog model — name, size, RAM floor, installed state — and download or delete local models with a live progress bar. The catalog renders the Host's answers distinctly, including the unconfigured, offline-catalog, invalid-manifest, and engine-down states, and a failed install keeps its error with a Retry action. Copy arrives through the locale dictionaries; every mutation writes through the `modelRegistry` Remote namespace.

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

Mount the plugin in the browser roster; it registers the «Model catalog» section (order 11) into the Settings shell.

### When to choose it

Choose this page when the composition mounts the model-registry capability and users must install local models themselves. Without the Host capability every action fails with `model-registry/not-configured`, which the page renders as its unconfigured state.

### Minimal configuration

```yaml
- id: ui-model-registry
  name: '@deepseek-ai/dsh-client-ui-model-registry'
```

The plugin takes no configuration; the Host provider owns `manifestUrl` and friends. The section depends on the Settings shell, the locale service, and the api-remotes assembly being mounted first.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`store.ts` joins one catalog snapshot with a per-model progress map: loads run `idle → loading → loaded/failed`, install/remove write through the Remote namespace, and forwarded `model-registry/progress` ticks replace the map entry until the terminal phase — `failed` keeps its tick for the retry posture, `done` clears it and reloads. The progress map never passes through an immer draft (the shared store engine loads no MapSet plugin); it is swapped wholesale. `RegistrySection.tsx` renders the catalog states and one card per model, owns the delete-confirmation dialog, and interpolates locale templates locally.

### Source map

| File | Role |
|---|---|
| [`src/client/store.ts`](src/client/store.ts) | `ModelRegistryStore`: catalog snapshot + progress mirror over the Remote namespace |
| [`src/client/RegistrySection.tsx`](src/client/RegistrySection.tsx) | The section component: state banners, model cards, progress rows, delete confirmation |
| [`src/client/locales.ts`](src/client/locales.ts) | zh/en copy dictionaries |
| [`src/client/index.ts`](src/client/index.ts) | Browser plugin body: dictionaries, store, `settings.section` registration |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [dsh-model-registry](../../llm/model-registry/README.md) — the capability seam this page drives.
- [dsh-model-registry-file](../../llm/model-registry-file/README.md) — the fileserver+Ollama provider answering the catalog.
- [dsh-client-ui-settings-models](../ui-settings-models/README.md) — the provider-configuration page beside this one.

-----

<a id="model-experience"></a>
## Model Experience

None, as this browser settings page registers no prompt, tool, or session event; installed models reach requests only through the llm-pi-ai route the provider mirrors.

#### KV Cache effect

None; the page never changes any model request or request prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when the page is incomplete on its own. They are current package constraints.

- **No cancel action** — the `cancel` copy exists for the confirmation dialog only; a running download cannot be cancelled from the page (the Host accepts a signal but no control rides it yet).
- **One flat list** — catalog models render in manifest order; no search, filter, or grouping.
- **Progress shows download only** — verifying and registering phases render as the downloading row's absence of movement; no phase-specific copy yet.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
