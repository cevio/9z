# @9z/user-center-shared

用户中心的公开地址契约。`userCenterPagePath` 和 `userCenterApiPath` 生成页面及表单请求地址。`userCenterLoginEntry` 提供登录页面、表单提交路径和挑战跳转，供授权服务装配。

本包只依赖 Gateway 的浏览器安全路径入口，没有运行时资源。通过根 `pnpm test` 验证实际跳转。
