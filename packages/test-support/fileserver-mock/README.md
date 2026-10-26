---
description: "Programmable internal-fileserver mock for model-registry tests: manifest.json plus GGUF bytes with HTTP Range support, for test authors exercising catalog and install paths."
kind: "package-library"
---

# @deepseek-ai/dsh-fileserver-mock

English | [中文](README.zh.md)

## Summary

This package gives model-registry tests a scriptable internal fileserver: `createFileserverMock()` serves the current model set as a v1 `manifest.json` and GGUF bytes at `/models/<id>.gguf` with single-range resume support, all on one ephemeral port. Test authors replace the model set with `setManifest`, inject broken bodies with `serveRawManifest`, and cut the wire with `disconnect`/`reconnect` to exercise offline catalogs and failed downloads. Use it only from in-repository Vitest suites through `devDependencies`; it is never mounted in product compositions.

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

Start the mock, declare the models your test installs, and point the provider under test at `manifestUrl`.

### Scripting the fileserver

| Call | Effect |
|---|---|
| `setManifest(models)` | Serve a v1 manifest derived from the specs (id, bytes, recomputed sha256/sizeBytes) |
| `serveRawManifest(body)` | Serve an arbitrary body verbatim (broken-manifest cases) |
| `gguf(spec)` | Serve GGUF bytes for one id |
| `disconnect()` / `reconnect()` | Destroy in-flight sockets and refuse new ones / accept again |
| `close()` | Stop the server and reject if the port cannot close |

The manifest's `sha256` defaults to the hash of the served bytes; pass an explicit `sha256` in the spec to force a checksum-mismatch install.

### What can go wrong

- **`gguf()` for an id absent from the manifest set answers 404** — declare the model set first with `setManifest`.
- **`disconnect()` destroys sockets** — clients observe transport failures, not HTTP errors; tests that need an HTTP-level failure script a raw manifest or close the server instead.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

One `node:http` server answers two routes: `/manifest.json` returns the current body string, and `/models/<id>.gguf` returns the bytes registered for that id, honoring exactly the `bytes=<start>-` suffix form of `Range` with a 206 (and 416 when the start passes the end). `disconnect()` flips an accept flag and destroys every tracked socket, so in-flight reads abort and new connections are refused at the handler — the transport-level failure a real fileserver outage produces.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | `createFileserverMock`: listener, manifest projection, range reads, socket lifecycle |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [dsh-model-registry-file](../../llm/model-registry-file/README.md) — the provider whose catalog and install paths this mock exercises.
- [dsh-llm-mock-server](../llm-mock-server/README.md) — the sibling fault server for LLM adapters.
- [Testing policy](../../../docs/testing.md) — the coverage tiers this mock serves.

-----

<a id="model-experience"></a>
## Model Experience

None, as this test server stands in for a fileserver without invoking any model.

#### KV Cache effect

None; requests terminate locally and never reach a provider cache.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when the mock needs special care. They are current package constraints.

- **Single-range only** — only `bytes=<start>-` is honored; suffix and multi-part ranges answer 200 with the full body.
- **One manifest at a time** — the manifest set is global to the mock instance; interleaved scenarios need separate instances.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
