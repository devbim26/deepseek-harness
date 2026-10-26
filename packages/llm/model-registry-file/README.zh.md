---
description: "ctx.modelRegistry 的提供方：读取内部文件服务器的 manifest.json，以 SHA-256 校验与 Range 断点续传下载 GGUF，通过 HTTP 将模型注册进本地 Ollama，并镜像到 llm-pi-ai 设置路由。"
kind: "package-reference"
---

# @deepseek-ai/dsh-model-registry-file

[English](README.md) | 中文

## 概述

使用 `dsh-model-registry-file` 让模型目录面板由内部文件服务器驱动：它读取 v1 `manifest.json`，将每个条目与本地 Ollama 的已安装状态合并，并以显式的 `unconfigured`／`invalid`／`offline` 状态响应 `ctx.modelRegistry` 目录调用。安装过程下载 GGUF（滚动 SHA-256 与 HTTP-Range 断点续传），通过 Ollama 自身的 HTTP API 注册模型，并镜像写入 `llm-pi-ai` 用户层，让模型选择器无需新增 LLM 代码即可列出它。删除操作移除引擎中的模型与镜像条目。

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

将本提供方与 seam 一同挂载；它注册唯一的服务目标并持有 `model-registry` 设置命名空间。

### 何时选择

当模型来自内部文件服务器的 manifest、并通过本地 Ollama 提供服务时选择本提供方。闭环部署将它与 model-registry seam 及设置面板配对；没有本提供方时，seam 以 `model-registry/not-configured` 明确失败。

### 最小配置

```yaml
- name: '@deepseek-ai/dsh-model-registry'
- name: '@deepseek-ai/dsh-model-registry-file'
  config:
    manifestUrl: https://files.corp.local/models/manifest.json
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `manifestUrl` | `''` | 内部文件服务器 manifest 地址；为空时面板处于 `unconfigured` |
| `ollamaBaseUrl` | `http://127.0.0.1:11434` | 本地 Ollama HTTP 基地址 |
| `manifestCacheMs` | `300000` | manifest 缓存时长（毫秒） |

生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-model-registry-file)是每个受支持字段及其 JSDoc 的穷尽式真源。

### Manifest v1

manifest 是一份 JSON 文档；每个字段都在文件边界处校验，任何安装都不会在校验前触碰网络。每个条目携带 `id`、`name`、`version`、`ggufUrl`（http/https）、`sha256`（64 位小写十六进制）、`sizeBytes`（正整数）、`modelfile`，以及可选的 `description`／`minRamGb`。重复 id 与未知版本会携带面板可渲染的原因被拒绝。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

提供方按文件清晰切分：`manifest.ts` 把文档校验为 `RegistryModelEntry`；`download.ts` 将 GGUF 流式下载到临时路径，带预检磁盘空间、单区间续传与滚动哈希（不匹配即删除文件）；`ollama.ts` 直接使用引擎自身的 HTTP API（`/api/tags`、`/api/create`、`/api/delete`），不依赖 CLI 二进制；`pi-ai-sync.ts` 是计算 `ctx.settings.mutate` 路径操作的纯函数集合，用于 `llm-pi-ai` 用户层；`index.ts` 把它们组装为一个带 TTL 目录缓存的 `ModelRegistryTarget`。目录回答从不为空状态抛错：文件服务器不可达且缓存已预热时回答 `offline`，manifest 损坏时回答 `invalid` 并携带解析原因，`manifestUrl` 为空时回答 `unconfigured`——配置错误响亮失败，而不是空白面板。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/manifest.ts`](src/manifest.ts) | Manifest v1 校验为可安装条目 |
| [`src/download.ts`](src/download.ts) | 流式下载：空间检查、续传、SHA-256、稳定错误码 |
| [`src/ollama.ts`](src/ollama.ts) | Ollama HTTP 客户端：tags、流式 create、delete |
| [`src/pi-ai-sync.ts`](src/pi-ai-sync.ts) | `llm-pi-ai` 镜像的纯设置路径操作 |
| [`src/index.ts`](src/index.ts) | 插件主体：设置命名空间、目录缓存、安装编排 |
| — | 不发布运行时不变式配套项；本代中目标是 seam 的唯一注册者，所有归属关系都通过 seam 持有的 busy-guard 与进度转发断言。 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [dsh-model-registry](../model-registry/README.zh.md)——本提供方注册进入的 seam。
- [LLM 包映射](../README.zh.md)——llm 组与各角色。
- [Settings](../../settings/settings/README.zh.md)——镜像写入所用的 installSection／mutate API。

-----

<a id="model-experience"></a>
## 模型体验

间接地，通过其安装写入的 `llm-pi-ai` 用户层镜像；模型选择器与适配器拥有所有模型可见效果。

#### KV Cache 影响

无；安装只改变本地存在哪些模型，从不改变模型请求的内容或前缀。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明本提供方单独使用时在哪些方面不完整。它们是当前包约束。

- **`installedVersion` 是引擎摘要**——目录无法把已安装构建与 manifest 版本比较，`update-available` 延期至 manifest 携带机器可读的构建版本。
- **下载落在操作系统临时目录**——GGUF 大于临时卷剩余空间时在开始前即失败；本增量中目标路径不可配置。
- **仅支持单区间续传**——多区间请求与镜像／并行下载不在范围内；忽略 `Range` 的服务器会从零开始。
- **manifest 无认证**——manifest 地址是普通 HTTP(S)；保密性由企业网络访问控制负责。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
