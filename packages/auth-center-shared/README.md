# @9z/auth-center-shared

授权中心的共享契约。包根提供 `authorization.web` 方法名、各操作输入及结果的编解码。`./scene` 提供场景和授权跳转地址，`./failure` 提供稳定的登录过期错误标识。这两个子入口支持浏览器构建。

本包没有运行时资源。消费服务依赖本包并通过 Micro 调用 Auth Center。通过根 `pnpm test` 验证生产者和消费方的契约。
