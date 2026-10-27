# Agent Note: model-registry — 本地模型的目录与安装生命周期

Status: implemented

[English](2026-10-26-model-registry.md) | 中文

## 问题

企业闭环部署（阶段 1 规格，`docs/superpowers/specs/2026-10-26-corp-closed-loop-design.md`）需要一个设置面板：用户从内部文件服务器的 `manifest.json` 中挑选模型，经完整性校验下载 GGUF，并在现有模型选择器中看到它——不新增 LLM 层代码，也不依赖 CLI。此前 harness 没有安装生命周期的 seam：目录、下载与服务引擎状态都要有归属，而「配置错误要响亮失败」（未配置或损坏的来源必须渲染为具名状态，而非空列表）是产品要求。

## 决策

完整的 capability seam（`dsh-model-registry` Service Definition + `dsh-model-registry-file` 提供方 + `dsh-client-ui-model-registry` 面板），只落在既有扩展点上：settings（`installSection`／`mutate`）、Typert Remote（`@Remote` 方法加上 `API_REMOTE_FORWARDED_EVENTS` 中转发的 `model-registry/progress` 事件）、以及 `settings.section` 槽位。agent 循环与 `agent-loop` 包未动。

### Ollama 注册走其 HTTP API，而非 CLI

安装调用 `POST /api/create`（流式读取 ndjson 状态直到 `success`），删除调用 `DELETE /api/delete`，已装状态读取 `GET /api/tags`。规格写的是 `ollama create --file`；HTTP 路径产生相同的引擎状态，却没有 PATH 依赖、subprocess 接线与引号风险，且测试中的假引擎只是一个 `node:http` 处理器。manifest 的 `modelfile` 内容随 create 请求原样携带在已下载 GGUF 路径旁。

### 模型选择器中的出现是设置变更，而非 LLM 代码

提供方把每个已安装模型镜像进 `llm-pi-ai` 用户层（来自纯函数 `pi-ai-sync.ts` 的 `ctx.settings.mutate` 路径操作）：缺失时创建规范 `ollama` 路由（`api: openai-completions`、`baseURL: <引擎>/v1`），并只维护该路由 `models` 数组中自己的条目——从不改写用户配置的字段。`dsh-llm-pi-ai` 本就在设置变更时重注册路由并发出 `llm/adapters-updated`，因此选择器与 Models 页零新增 LLM 层代码即可刷新（「Plugins, not loop changes」规则在构造上成立）。不携带 `contextWindow` 的 manifest 条目继承 pi-ai 的模型默认值；manifest 模式有意不复制该旋钮。

### 空状态是 wire 契约的一部分

`RegistryCatalogView` 是封闭联合——`ready`／`offline`（刷新失败后由缓存供给）／`unconfigured`（空 `manifestUrl`，带可操作的指引）／`invalid`（解析或传输原因）——面板据此渲染诊断而非空白列表。安装上报 `downloading` 刻度（字节 + 速度），随后 `verifying`、`registering`，以及 runtime 附加的终止相位 `done`／`failed`；busy-guard 在 Host 上按模型 id 串行化安装。

### 本变更携带的 Node-22 本地构建修复

两处构建基础设施偏离，在 CI 的 Node 24 上均为空操作，而在 Node 22（本机低于 `^22.19` 引擎下限）上为本地构建所必需：

- `packages/client/tsdown.client.ts` 通过向上寻找仅存在于根的 `tsconfig.base.json` 标记来解析仓库根。旧的 `new URL('../..', import.meta.url)` 推导在 tsdown 的 `unrun` 配置加载器把预设内联进临时模块时会指向 `node_modules`（Node 22 使用该加载器；Node 24 使用原生加载器，从不内联）。split-face 的 `packages/api/remotes` 自带 `tsconfig.host.json`，因此该文件不能当根标记。
- 同一预设改用普通 `readdirSync` 遍历读取 workspace manifest，替代 `globSync('packages/*/*/package.json')`：在打包器的 worker 线程内，22.19 之前的 Node 在 Windows 上会返回不完整的匹配集，表现为非确定性的「没有包声明该名称」构建失败。`unrun` 同时成为显式的根 devDependency（tsdown 的可选 peer），Node 22 的配置加载器才得以运行。

## 验证

- 行为套件：runtime busy-guard／进度（`model-registry/tests/runtime.spec.ts`）、manifest 校验、下载引擎（完整／续传／校验和／空间／200 重启）、Ollama 客户端、提供方目录状态 + 安装/删除 + 镜像（`model-registry-file/tests/provider.spec.ts`，对着 `dsh-fileserver-mock` 与假引擎）、store 与分节（`ui-model-registry/tests/*.client.spec.ts`，jsdom）。
- 真实 Ollama 往返（`tests/install.e2e.ts`）在没有 `DSH_MODEL_REGISTRY_E2E=1` 与真实引擎时自跳过；本次保持跳过（本机无 Ollama），需要在有引擎的机器上跑一次。
- 组合门禁：`verify-cordis-config`、`verify-module-graph`（已再生成）、`verify-runtime-closure`，以及两个构建面（`build:lib:host` 生成 `typert.host`／`typert.remote-client` 工件；`build:lib:client` 打包面板）本地全部通过。
- 快照策略：增量 1 不新增模型可见输入，也没有会话事件（进度走转发的 Cordis 事件，而非会话日志），故按「Model-visible ⟺ logged」规则无需新的 recorded-session 快照。

## 限制与延期工作

- `installedVersion` 是引擎摘要，`update-available` 需等 manifest 携带机器可读的构建版本。
- 下载落在操作系统临时目录；可配置目标与中途取消随 corp 交付（增量 3）到来。
- 目录的 `stale: false` 字段是预留：本增量不含后台刷新。
- manifest 认证不在范围内；保密性由网络层访问控制负责。
