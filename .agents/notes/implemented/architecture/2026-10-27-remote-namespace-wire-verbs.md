# Agent Note: gateway client — wire verbs must not collide with namespace bookkeeping names

Status: implemented

English | [中文](2026-10-27-remote-namespace-wire-verbs.zh.md)

## Problem

The model-registry seam exposes Remote methods named `install` and `remove` (`modelRegistry/install`, `modelRegistry/remove`). The client gateway refused to mount them: `RemoteNamespaceService` kept its registration bookkeeping in prototype members named `install`, `installDirect`, `installScoped`, `remove`, and `has`, and `assertMethodAvailable` rejects every wire method whose name exists on the service prototype. Every browser composition carrying the model-registry remote therefore failed at plugin load with `client api: method "modelRegistry/install" conflicts with its namespace service`. The reservation itself is correct — a wire method must never shadow a real service member — but the reserved names were incidental: private bookkeeping verbs occupied ordinary wire vocabulary.

## Decision

The bookkeeping members were renamed off the wire vocabulary: `install` to `addMethod`, `installDirect` to `addDirect`, `installScoped` to `addScoped`, `remove` to `removeMethod`, `has` to `hasMethod`. `REMOTE_NAMESPACE_FIELDS` and the prototype check are unchanged, so genuine service members (`ctx`, `name`, `empty`, the new bookkeeping names, and everything the cordis `Service` base contributes) stay reserved and still fail loud. `gateway.client.spec.ts` pins both sides: a wire method named `empty` (a real service getter) still rejects with the conflict error, and a namespace mounting `install`/`remove` descriptors answers calls through its dynamic accessors.
