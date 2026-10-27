---
description: "模型注册表能力 seam（ctx.modelRegistry）：为可下载的本地模型提供目录读取与安装生命周期（busy-guard、进度事件），面向组合作者与面板提供方。"
kind: "package-reference"
---

# @deepseek-ai/dsh-model-registry

[English](README.md) | 中文

## 概述

使用 `dsh-model-registry` 通过一个服务提供模型目录与本地模型安装：`ctx.modelRegistry.catalog()` 返回目录及其空状态，`install`／`remove` 在按模型 id 的 busy-guard 下驱动唯一注册的服务目标，并发出 `model-registry/progress` 事件。当组合需要让用户下载本地模型、又不能把 seam 绑定到特定厂商时选择它；已交付的提供方是 `dsh-model-registry-file`（内部文件服务器 + 本地 Ollama）。未注册提供方时，所有调用以 `model-registry/not-configured` 明确失败。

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

将本服务与一个提供方包一同挂载；Remote 命名空间 `modelRegistry` 随即为配置界面服务。

### 何时选择

当界面需要读取目录或控制可下载本地模型的安装、且必须保持厂商无关时选择本 seam。机制（哪个文件服务器、哪个引擎）由提供方包决定；两者都不挂载的组合照常工作，每个 `ctx.modelRegistry` 调用以 `model-registry/not-configured` 拒绝。

### 最小配置

```yaml
- name: '@deepseek-ai/dsh-model-registry'
- name: '@deepseek-ai/dsh-model-registry-file'
```

服务本身不接受配置；提供方行持有 `manifestUrl`、`ollamaBaseUrl` 与 `manifestCacheMs`（见其 README）。本代预期恰好一个目标；第二个注册是组合错误，注册时抛出。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

Service Definition 拥有生命周期而非机制：注册的 `ModelRegistryTarget` 拉取目录并驱动服务引擎，runtime 按模型 id 串行化安装（重复调用得到 `model-registry/busy`），为它转发到 `model-registry/progress` 事件的每个进度刻度附上模型 id，并自行发出终止刻度 `done`／`failed`。注册基于 effect：目标随调用 fiber 注册，重复 id 在注册时被拒绝。Remote 命名空间 `modelRegistry` 通过 `@Remote` 方法暴露 `catalog`、`install` 与 `remove`；失败词汇（`RemoteErrorDetailsMap`）命名面板渲染的每个空状态与失败。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | `ModelRegistryRuntime`：目标注册表、busy-guard、进度转发、Remote 方法 |
| [`src/types.ts`](src/types.ts) | 客户端安全词汇：目录视图、进度、目标契约、cordis 事件、Remote 错误分类 |
| — | 不发布运行时不变式配套项；目标映射与安装集合是单个 runtime 实例的私有数据，busy-guard 与进度转发通过行为测试覆盖，而非独立观测。 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [dsh-model-registry-file](../model-registry-file/README.zh.md)——已交付的文件服务器 + Ollama 提供方。
- [dsh-client-ui-model-registry](../../client/ui-model-registry/README.zh.md)——构建于本 seam 之上的设置面板。
- [LLM 包映射](../README.zh.md)——llm 组与各角色。
- [能力 seam 词汇条目](../../../docs/glossary.zh.md)——本包遵循的 Service Definition／Provider／Consumer 三件套。

-----

<a id="model-experience"></a>
## 模型体验

无：安装生命周期服务不注册任何提示词、工具或会话事件；已安装的模型仅通过其提供方镜像的 `llm-pi-ai` 路由进入请求。

#### KV Cache 影响

无；本服务从不更改任何模型请求或请求前缀。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明本 seam 单独使用时在哪些方面不完整。它们是当前包约束。

- **本代仅一个目标**——runtime 分发到唯一注册的目标；需要第二个模型来源（中央 GPU 服务器）的组合需要设计变更，而非又一次注册。
- **进度是进程级的**——每个 `model-registry/progress` 刻度到达发出上下文的每个监听者；没有按会话或按调用方的过滤。
- **没有更新检测**——目录携带已安装摘要而非可比较的构建版本，`update-available` 因此延期（见 corp 阶段 1 Agent Note）。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
