# gateway-shared 开发指引

本包负责 HOM、View 和首页导航的共享契约，以及能力提供方的 HOM 文件路由装配。使用方式见 [README.md](README.md)。

- 公开类型和编解码沿用 `src/protocol.ts` 的协议定义。入口可直接用同一份 Standard Schema 校验。
- 文件扫描和路径定义使用 Ainess Loader。Controller 收到服务名之后的原始路径、完整请求目标和原始编码参数。静态段的匹配使用该段解码后的比较值。
- Controller 通过 Cordis Context 调用所属服务的 Model。RPC 方法管理字节与协议转换，目录及监听生命周期由宿主装配。
- 首页导航辅助函数只调用 `gateway` 的公开协议。发布权限、版本和存储归目录服务管理。
- 根目录完整验证用 `pnpm test`。本包测试使用实际 Ainess TCP RPC 验证方法与路径分发。
