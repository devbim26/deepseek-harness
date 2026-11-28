---
description: "面向技术要求（ТЗ）修订版注册表文件的模型侧 tz_search 工具，供组合或排查技术要求回答的用户与维护者阅读。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-tz

[English](README.md) | 中文

## 概述

`dsh-tool-tz` 为 agent（智能体）提供 `tz_search` 工具，直接回答关于技术要求（ТЗ）的问题，数据来自一个修订版的注册表文件：每条匹配结果返回要求 ID、地址（部分、条款、页码）、表述、检查规则和逐字引文。工具读取本地 JSON 注册表及其修订版清单，不依赖外部服务器或文件系统提供者，并在进程生命周期内缓存已加载的注册表。一个必填配置字段指向注册表文件，部署可以按预设或白名单行挂载该工具。凡是要求 agent 引用 ТЗ 要求（含地址与引文）而非转述的场景都可以使用它。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在 agent 组合中挂载工具并给出注册表路径；agent 即可用一个子串查询搜索 ТЗ 要求，回答中引用 ID、地址与逐字引文。

### 何时选择

当某个修订版的 ТЗ 注册表以本地 JSON 文件存在、且部署要求答案以要求为依据时选择本包——客户端站点预设行与自定义 agent 白名单行都是这种组合。当需要跨修订版搜索、多维过滤查询或对要求计算判定结果时避免使用：工具只搜索一个修订版的注册表，不做任何计算。它不依赖其他服务——无需子进程、文件系统提供者或溢出存储——注册表文件缺失或损坏时在首次调用处明确失败。

### 最小配置

`registryPath` 为必填且无默认值：组合缺省时加载即失败；该值指向某个修订版的 `registry.json`，其数据根目录的 `tz-revisions.json` 清单（修订版文件上方两级）提供修订版签名。

```yaml
- name: '@deepseek-ai/dsh-tool-tz'
  config:
    registryPath: !!js process.env.TZ_REGISTRY_PATH ?? process.cwd() + '/tz-demo/data/revisions/5/registry.json'
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `registryPath` | 必填 | 一个修订版注册表文件的路径；数据根目录的 `tz-revisions.json`（上方两级）提供修订版签名 |

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-tool-tz)是全部可接受字段的权威来源。

### 每次调用做什么

agent 发送一个查询子串。工具对查询和每条记录的搜索文本做同样的归一化——小写、`ё` 转 `е`、移除全部空白、折叠连字符与引号变体——并按文件顺序返回合并的 `id`、`section`、`title`、`short`、`rule`、`quote` 文本包含归一化查询的所有记录。结果携带修订版签名（编号、名称、日期，来自清单）、至多 20 条记录（含 `id`、`partName`、`section`、`title`、`page`、`short`、`rule`、`quote`、`approval`），匹配超过 20 条时附带计数器说明完整命中数并请模型细化查询。零命中时直接说明。`quote` 字段是 ТЗ 文档的逐字文本；渲染结果明确标注这一点，模型因此原样引用。

### 失败

文件缺失、不可读或非 JSON 时调用以 `TZ_REGISTRY_UNREADABLE` 失败，消息给出路径；注册表记录缺少必备字段时以 `TZ_REGISTRY_INVALID` 失败并给出坏记录数量；记录的 `rev` 在清单中没有对应条目、或注册表混入多个修订版时以 `TZ_REVISION_MISMATCH` 失败并给出记录 ID。空查询在注册表加载之前即作为参数错误拒绝。加载失败不缓存，注册表文件在失败调用之后补齐即可被下一次调用读取；加载成功后注册表在进程生命周期内缓存。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节——点击展开</summary>

本包是单个插件背后的三个小模块。`registry.ts` 读取注册表文件与数据根目录清单，校验每条记录的字段集合与类型，交叉核对每条记录的 `rev` 与清单，返回 `{ rev, revision, records }`；每次拒绝都是携带稳定码的 `TzRegistryError`（`HarnessError` 子类）。`search.ts` 持有对 `tz-demo/tools/lib.mjs`（`normalize`）的归一化移植以及合并搜索文本上的单子串匹配；`format.ts` 渲染模型可见的俄文文本与宿主 `presentCall` 视图。

设计决策：

- **进程内、文件支撑。** 演示注册表是属于一个修订版的单个 JSON 文件；外部 MCP 服务器只会为一个能力增加进程与传输接缝。插件直接读取文件，与 `dsh-tool-fs` 这种自持数据访问的插件形态一致。
- **懒加载、进程级缓存。** 注册表在首次调用时加载而非插件挂载时，组合因此可以在注册表路径仅对部分部署有效的宿主上挂载工具；成功加载在插件闭包内缓存，失败不缓存。
- **修订版签名而非修订版选择。** 工具从不选择修订版；文件属于一个修订版，文件旁的清单条目给出其名称。记录 `rev` 与清单的交叉核对把过期或手工混入的注册表变成响亮失败，而不是被静默贴错标签的答案。
- **单归一化子串、与演示一致。** 归一化器是演示库 `normalize` 的逐字移植，演示站点匹配的查询即工具匹配的查询；搜索字段遵循计划的决策（不含 `domain`），是演示页 `SEARCH_TEXT` 的有意子集。

| 源文件 | 职责 |
|---|---|
| `src/index.ts` | 插件、Config schema、`defineTool` 注册、规范输出 schema |
| `src/registry.ts` | 注册表与清单加载、记录校验、`TzRegistryError` 码 |
| `src/search.ts` | `normalize` 移植、搜索文本组装、单子串匹配、20 条上限 |
| `src/format.ts` | 模型可见结果文本、宿主 `presentCall` 视图 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [工具编写参考](../../../docs/cookbook/adding-a-tool.zh.md) —— 本包遵循的 `defineTool` 契约。
- [配置目录](../../../docs/config-catalog.zh.md) —— 生成的 `registryPath` 条目。
- [工具目录](../../../docs/tool-catalog.zh.md) —— 生成的 `tz_search` schema 条目。
- `tz-demo/tools/lib.mjs` —— 工具移植的归一化来源。
- `packages/bundle/web-app/client-north-waterfront.patch.yml` —— 挂载工具的客户端站点组合。

-----

<a id="model-experience"></a>
## 模型体验

### 请求上下文与条件

#### 模型看到什么

工具 schema 在工具可见的每次请求中贡献 `query` 参数描述与工具描述（俄文，说明 20 条上限与逐字引文）。每次调用的结果渲染修订版签名头部、命中数行，以及每条记录一个块：`ID · partName · section · page` 地址行、表述（`Требование:`）、规则（`Правило:`）、逐字引文（`Цитата (дословно): «…»`）与同意标记（`Согласовано:`）。零命中说明 `По запросу «…» ничего не найдено.`；截断说明 `Найдено <N>, показаны первые 20, уточните запрос.`

#### Token 影响

工具可见的每次请求都有固定的 schema 成本。结果随命中页增长：每个记录块携带完整的表述、规则与引文文本，由 20 条上限约束。

#### KV Cache 影响

工具定义与可见性不变时前缀稳定。插件生命周期或作用域限制可能使该 schema 的复用失效。结果内容按调用追加追加，不使可复用前缀失效。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制界定工具何时不适合。它们是当前的包约束，不是任务清单。

- **每个注册表文件一个修订版** —— 工具只搜索文件所属的修订版；跨修订版搜索与修订版选择是有意的裁剪。
- **仅子串搜索** —— 无过滤器（domain、class、severity）、无排序、无多词 AND/OR 逻辑；20 条上限加命中计数器即细化机制。
- **演示数据面** —— 记录是演示注册表的 13 个字段；存储后端支撑的来源（父计划 0.5）改变数据来源但不改变本契约。
- **无判定计算** —— `tz_check`（父计划 2.3b）需要 1.5 检查引擎，不在本包范围内。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
