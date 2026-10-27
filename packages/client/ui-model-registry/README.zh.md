---
description: "dsh web 客户端的模型目录设置页：基于 modelRegistry Remote 命名空间的目录卡片与实时下载进度，面向自行安装本地模型的用户。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-model-registry

[English](README.md) | 中文

## 概述

`dsh-client-ui-model-registry` 是 dsh web 客户端设置中的模型目录页：用户看到每个目录模型一张卡片——名称、大小、内存下限、安装状态——并以实时进度条下载或删除本地模型。目录把 Host 的回答渲染为不同状态，包括未配置、离线目录、manifest 无效与引擎不可达；失败的安装保留错误并给出重试。文案来自 locale 字典；每次变更都通过 `modelRegistry` Remote 命名空间写穿。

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

把插件挂进浏览器 roster；它向设置外壳注册「模型目录」分节（order 11）。

### 何时选择

当组合挂载了 model-registry 能力、且用户必须自行安装本地模型时选择本页。没有 Host 能力时每个动作以 `model-registry/not-configured` 失败，页面将其渲染为未配置状态。

### 最小配置

```yaml
- id: ui-model-registry
  name: '@deepseek-ai/dsh-client-ui-model-registry'
```

插件不接受配置；`manifestUrl` 等由 Host 提供方持有。分节依赖设置外壳、locale 服务与 api-remotes 组合先挂载。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

`store.ts` 把一份目录快照与按模型的进度映射合并：加载走 `idle → loading → loaded/failed`，install/remove 通过 Remote 命名空间写穿，转发的 `model-registry/progress` 刻度替换对应条目直到终止相位——`failed` 保留刻度以呈现重试姿态，`done` 清除刻度并重载目录。进度映射从不进入 immer 草稿（共享 store 引擎未加载 MapSet 插件），而是整体换入。`RegistrySection.tsx` 渲染目录状态与每模型一张卡片，持有删除确认对话框，并在本地插值 locale 模板。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/client/store.ts`](src/client/store.ts) | `ModelRegistryStore`：Remote 命名空间之上的目录快照 + 进度镜像 |
| [`src/client/RegistrySection.tsx`](src/client/RegistrySection.tsx) | 分节组件：状态横幅、模型卡片、进度行、删除确认 |
| [`src/client/locales.ts`](src/client/locales.ts) | zh／en 文案字典 |
| [`src/client/index.ts`](src/client/index.ts) | 浏览器插件主体：字典、store、`settings.section` 注册 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [dsh-model-registry](../../llm/model-registry/README.zh.md)——本页驱动的能力 seam。
- [dsh-model-registry-file](../../llm/model-registry-file/README.zh.md)——应答目录的文件服务器 + Ollama 提供方。
- [dsh-client-ui-settings-models](../ui-settings-models/README.zh.md)——与本页相邻的提供方配置页。

-----

<a id="model-experience"></a>
## 模型体验

无：本浏览器设置页不注册任何提示词、工具或会话事件；已安装的模型仅通过提供方镜像的 llm-pi-ai 路由进入请求。

#### KV Cache 影响

无；本页面从不更改任何模型请求或请求前缀。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明本页单独使用时在哪些方面不完整。它们是当前包约束。

- **没有取消动作**——`cancel` 文案仅用于确认对话框；进行中的下载无法从页面取消（Host 接受 signal，但尚无控制搭载其上）。
- **单一扁平列表**——目录模型按 manifest 顺序渲染；没有搜索、过滤或分组。
- **进度只显示下载**——校验与注册相位表现为下载行停住；尚无相位专属文案。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
