# Agent Note：gateway 客户端 —— wire 动词不得与命名空间簿记名冲突

Status: implemented

[English](2026-10-27-remote-namespace-wire-verbs.md) | 中文

## 问题

model-registry 能力缝暴露名为 `install` 和 `remove` 的 Remote 方法（`modelRegistry/install`、`modelRegistry/remove`），而 gateway 客户端拒绝挂载它们：`RemoteNamespaceService` 把自己的注册簿记放在名为 `install`、`installDirect`、`installScoped`、`remove`、`has` 的原型成员上，`assertMethodAvailable` 会拒绝任何与原型成员同名的 wire 方法。于是所有携带 model-registry remote 的浏览器组合在插件加载阶段即失败：`client api: method "modelRegistry/install" conflicts with its namespace service`。保留字检查本身是正确的 —— wire 方法绝不能遮蔽真实的 service 成员 —— 但被保留的名字是偶然的：私有簿记动词占据了普通的 wire 词汇。

## 决策

簿记成员改名，避开 wire 词汇：`install` 改为 `addMethod`，`installDirect` 改为 `addDirect`，`installScoped` 改为 `addScoped`，`remove` 改为 `removeMethod`，`has` 改为 `hasMethod`。`REMOTE_NAMESPACE_FIELDS` 与原型检查保持不变，因此真实 service 成员（`ctx`、`name`、`empty`、新的簿记名，以及 cordis `Service` 基类贡献的一切）仍然保留并且依旧 fail loud。`gateway.client.spec.ts` 同时钉住两侧：名为 `empty`（真实的 service getter）的 wire 方法依旧以冲突错误被拒绝；挂载 `install`/`remove` 描述符的命名空间通过其动态访问器应答调用。
