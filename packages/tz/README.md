---
description: "The TZ package group: the model-facing tool over a technical-requirements (TZ) revision registry file."
kind: "package-group"
---

# packages/tz

English | [中文](README.zh.md)

## Summary

The `tz/` group gives agents requirement-grounded answers about one revision of a technical-requirements (TZ) document: the model-facing `tz_search` tool in `tool-tz/` searches a local JSON registry file, cites each match's requirement ID, address (part, section, page), wording, check rule, and verbatim quote, and fails loudly when the registry or its revision manifest is missing or inconsistent. A composition mounts the tool with one config field — the registry path — and the loaded registry stays cached for the process lifetime.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

The package below provides TZ-requirement search; the package README owns the exact contract and failure codes.

| Package | Role | ctx key |
|---|---|---|
| [`tool-tz/`](tool-tz/README.md) | Model-facing `tz_search` tool over one revision's registry file and the data-root revision manifest | registers on `ctx.tools` |

The tool is self-contained by design: it owns its data access (a direct file read) rather than extending a provider seam, matching the deployment shape where the TZ registry is a demo data file rather than a service.

-----

<a id="related-documentation"></a>
## Related documentation

- [Tool authoring reference](../../docs/cookbook/adding-a-tool.md) — the `defineTool` contract the tool follows.
- `tz-demo/tools/lib.mjs` — the normalization source the search ports verbatim.
- `packages/bundle/web-app/client-north-waterfront.patch.yml` — the client-site composition that mounts the tool.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
