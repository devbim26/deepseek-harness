---
description: "TZ 包组：面向一个技术要求（ТЗ）修订版注册表文件的模型侧工具。"
kind: "package-group"
---

# packages/tz

[English](README.md) | 中文

## 概述

`tz/` 包组为 agent 提供以要求为依据的技术要求（ТЗ）文档回答能力：`tool-tz/` 中的模型侧 `tz_search` 工具搜索本地 JSON 注册表文件，引用每条匹配的要求 ID、地址（部分、条款、页码）、表述、检查规则与逐字引文，并在注册表或其修订版清单缺失或不一致时响亮失败。组合用一个配置字段——注册表路径——挂载工具，已加载的注册表在进程生命周期内保持缓存。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

下面的包提供 ТЗ 要求搜索；包 README 持有确切契约与失败码。

| 包 | 职责 | ctx 键 |
|---|---|---|
| [`tool-tz/`](tool-tz/README.zh.md) | 面向一个修订版注册表文件及数据根目录修订版清单的模型侧 `tz_search` 工具 | 注册到 `ctx.tools` |

该工具在设计上是自足的：它自持数据访问（直接文件读取）而非扩展提供者接缝，与「ТЗ 注册表是演示数据文件而非服务」的部署形态一致。

-----

<a id="related-documentation"></a>
## 相关文档

- [工具编写参考](../../docs/cookbook/adding-a-tool.zh.md) —— 工具遵循的 `defineTool` 契约。
- `tz-demo/tools/lib.mjs` —— 搜索逐字移植的归一化来源。
- `packages/bundle/web-app/client-north-waterfront.patch.yml` —— 挂载工具的客户端站点组合。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
