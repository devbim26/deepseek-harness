---
description: "用于 model-registry 测试的可编程内部文件服务器：manifest.json 与支持 HTTP Range 的 GGUF 字节，面向测试目录与安装路径的测试作者。"
kind: "package-library"
---

# @deepseek-ai/dsh-fileserver-mock

[English](README.md) | 中文

## 概述

本包为 model-registry 测试提供可编排的内部文件服务器：`createFileserverMock()` 在一个临时端口上把当前模型集投影为 v1 `manifest.json`，并在 `/models/<id>.gguf` 提供支持单区间续传的 GGUF 字节。测试作者用 `setManifest` 替换模型集，用 `serveRawManifest` 注入损坏的内容，用 `disconnect`／`reconnect` 切断与恢复连接，以覆盖离线目录与下载失败路径。仅通过 `devDependencies` 在仓库内的 Vitest 套件中使用；绝不挂载进产品组合。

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

启动 mock，声明测试要安装的模型，把被测提供方指向 `manifestUrl`。

### 编排文件服务器

| 调用 | 效果 |
|---|---|
| `setManifest(models)` | 从 spec 投影 v1 manifest（id、字节、重算的 sha256／sizeBytes） |
| `serveRawManifest(body)` | 原样提供任意内容（损坏 manifest 场景） |
| `gguf(spec)` | 为一个 id 提供 GGUF 字节 |
| `disconnect()` / `reconnect()` | 销毁在途连接并拒绝新连接 / 恢复接受 |
| `close()` | 停止服务器，端口无法关闭时拒绝 |

manifest 的 `sha256` 默认为所提供字节的哈希；在 spec 中显式传入 `sha256` 可强制制造校验和不匹配的安装。

### 可能出错的地方

- **为 manifest 集中不存在的 id 调用 `gguf()` 会得到 404**——先用 `setManifest` 声明模型集。
- **`disconnect()` 销毁连接**——客户端观察到传输层失败而非 HTTP 错误；需要 HTTP 级失败的测试改用原始 manifest 或关闭服务器。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

一个 `node:http` 服务器应答两个路由：`/manifest.json` 返回当前内容字符串，`/models/<id>.gguf` 返回为该 id 注册的字节，并只支持 `bytes=<start>-` 后缀形式的 `Range`（206 应答；起点越界时 416）。`disconnect()` 翻转接受标志并销毁所有已跟踪连接，在途读取中止、新连接在处理器处被拒——这正是真实文件服务器宕机产生的传输层失败。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | `createFileserverMock`：监听器、manifest 投影、区间读取、连接生命周期 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [dsh-model-registry-file](../../llm/model-registry-file/README.zh.md)——本 mock 所覆盖目录与安装路径的提供方。
- [dsh-llm-mock-server](../llm-mock-server/README.zh.md)——LLM 适配器的姊妹故障服务器。
- [测试策略](../../../docs/testing.zh.md)——本 mock 服务的覆盖层级。

-----

<a id="model-experience"></a>
## 模型体验

无：本测试服务器替代文件服务器，不调用任何模型。

#### KV Cache 影响

无；请求在本地终结，从不到达提供方缓存。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明 mock 需要注意的方面。它们是当前包约束。

- **仅单区间**——只支持 `bytes=<start>-`；后缀与多段区间以 200 返回完整内容。
- **同一时刻只有一份 manifest**——manifest 集对 mock 实例是全局的；交织场景需要多个实例。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
