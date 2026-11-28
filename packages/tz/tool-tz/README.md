---
description: "The model-facing tz_search tool over a technical-requirements (TZ) revision registry file, for users and maintainers composing or debugging TZ-requirement answers."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-tz

English | [中文](README.zh.md)

## Summary

`dsh-tool-tz` gives the agent a `tz_search` tool that answers technical-requirements (TZ) questions from one revision's registry file: each match returns the requirement ID, its address (part, section, page), the wording, the check rule, and the verbatim quote. The tool reads a local JSON registry and its revision manifest with no external server or filesystem provider and caches the loaded registry for the process lifetime. One required config field names the registry file, so a deployment mounts the tool per preset or whitelist row. Use it wherever an agent must cite TZ requirements with addresses and quotes rather than paraphrase them.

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

Mount the tool in an agent composition with the registry path, and the agent searches TZ requirements with one substring query; the answer cites IDs, addresses, and verbatim quotes.

### When to choose it

Choose it when one revision's TZ registry lives in a local JSON file and the deployment wants requirement-grounded answers — the client-site preset row and the custom-agent whitelist row are both compositions of this kind. Avoid it when you need cross-revision search, filtered multi-floor queries, or verdict computation over requirements: the tool searches exactly one revision's registry and computes nothing. It needs no other service — no subprocess, filesystem provider, or spill store — and fails loudly at the first call when the registry file is missing or malformed.

### Minimal configuration

`registryPath` is required with no default: a composition that omits it fails at load, and the value names the `registry.json` of one revision whose data-root `tz-revisions.json` manifest (two levels above the revision file) supplies the revision signature.

```yaml
- name: '@deepseek-ai/dsh-tool-tz'
  config:
    registryPath: !!js process.env.TZ_REGISTRY_PATH ?? process.cwd() + '/tz-demo/data/revisions/5/registry.json'
```

| Field | Default | Meaning |
|---|---|---|
| `registryPath` | required | Path to the registry file of one revision; the data-root `tz-revisions.json` (two levels up) supplies the revision signature |

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-tool-tz) is the exhaustive source for the accepted field.

### What each call does

The agent sends one query substring. The tool normalizes both the query and each record's search text — lowercasing, `ё` to `е`, all whitespace removed, dash and quote variants folded — and returns every record whose combined `id`, `section`, `title`, `short`, `rule`, and `quote` text contains the normalized query, in file order. A result carries the revision signature (number, name, date, from the manifest), up to 20 records with `id`, `partName`, `section`, `title`, `page`, `short`, `rule`, `quote`, and `approval`, and — when more than 20 match — a counter naming the full match count and asking the model to refine the query. Zero matches say so plainly. The quote field is the TZ document's verbatim text; the rendered result marks it as such so the model cites it literally.

### Failures

A missing file, an unreadable file, or a non-JSON file fails the call with `TZ_REGISTRY_UNREADABLE` and a message naming the path; a registry whose records lack required fields fails with `TZ_REGISTRY_INVALID` naming the broken-record count; a record whose `rev` has no manifest entry, or a registry mixing revisions, fails with `TZ_REVISION_MISMATCH` naming the record ID. An empty query is an argument error before the registry loads. A failed load leaves no cache, so a registry file that appears after a failed call is picked up on the next call; a successful load caches the registry for the process lifetime.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package is three small modules behind one plugin. `registry.ts` reads the registry file and the data-root manifest, validates every record's field set and types, cross-checks each record's `rev` against the manifest, and returns `{ rev, revision, records }`; every refusal is a `TzRegistryError` (`HarnessError` subclass) with a stable code. `search.ts` owns the normalization port of `tz-demo/tools/lib.mjs` (`normalize`) and the single-substring match over the concatenated search text; `format.ts` renders the model-facing Russian text and the host `presentCall` view.

Design decisions:

- **In-process, file-backed.** The demo registry is one JSON file owned by one revision; an external MCP server would add a process and a transport seam for no capability. The plugin reads the file directly, matching the `dsh-tool-fs` shape of a plugin that owns its data access.
- **Lazy load, process-lifetime cache.** The registry loads at the first call, not at plugin mount, so a composition can mount the tool on hosts where the registry path is only valid for some deployments; a successful load is cached in the plugin closure, and a failed load is not cached.
- **Revision signature, not revision choice.** The tool never selects a revision; the file belongs to one revision, and the manifest entry beside the file names it. The cross-check of record `rev` values against the manifest turns a stale or hand-mixed registry into a loud failure rather than a silently mislabeled answer.
- **One normalized substring, demo parity.** The normalizer is a verbatim port of the demo library's `normalize`, so a query the demo site matches is a query the tool matches; search fields follow the plan's decision (no `domain`), which is a deliberate subset of the demo page's `SEARCH_TEXT`.

| Source | Role |
|---|---|
| `src/index.ts` | Plugin, Config schema, `defineTool` registration, canonical output schema |
| `src/registry.ts` | Registry and manifest loading, record validation, `TzRegistryError` codes |
| `src/search.ts` | `normalize` port, search-text assembly, single-substring match, 20-record cap |
| `src/format.ts` | Model-facing result text, host `presentCall` view |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Tool authoring reference](../../../docs/cookbook/adding-a-tool.md) — the `defineTool` contract this package follows.
- [Configuration catalog](../../../docs/config-catalog.md) — the generated `registryPath` entry.
- [Tool catalog](../../../docs/tool-catalog.md) — the generated `tz_search` schema entry.
- `tz-demo/tools/lib.mjs` — the normalization source the tool ports.
- `packages/bundle/web-app/client-north-waterfront.patch.yml` — the client-site composition that mounts the tool.

-----

<a id="model-experience"></a>
## Model Experience

### Request context and condition

#### What the model sees

The tool schema contributes its `query` parameter description and the tool description (Russian, naming the 20-record cap and the verbatim quote) to every request where the tool is visible. Each call's result renders the revision signature header, the match count line, and one block per record: the `ID · partName · section · page` address line, the wording (`Требование:`), the rule (`Правило:`), the verbatim quote (`Цитата (дословно): «…»`), and the approval flag (`Согласовано:`). A zero-match result says `По запросу «…» ничего не найдено.`; a capped result says `Найдено <N>, показаны первые 20, уточните запрос.`

#### Token effect

Fixed schema cost on every request where the tool is visible. Result growth scales with the match page: each record block carries the full wording, rule, and quote text, bounded at 20 records by the cap.

#### KV Cache effect

Prefix-stable while the tool definition and visibility are unchanged. Plugin lifecycle or scoped restrictions may invalidate reuse from this schema. Result content is append-only per call and does not invalidate the reusable prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when the tool is a poor fit. They are current package constraints, not a task backlog.

- **One revision per registry file** — the tool searches exactly the revision the file belongs to; cross-revision search and revision selection are deliberate cuts.
- **Substring search only** — no filters (domain, class, severity), no ranking, and no multi-term AND/OR logic; the 20-record cap plus the match counter is the refinement mechanism.
- **Demo data plane** — records are the demo registry's 13 fields; a storage-backed source (parent plan 0.5) changes the data source but not this contract.
- **No verdict computation** — `tz_check` (parent plan 2.3b) needs the 1.5 check engine and is out of this package's scope.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
