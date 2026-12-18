# 服务启动共享包

- 本包提供服务 CLI 共用的环境文件定位、Ainess 启动进程生命周期和 Registry 地址读取。
- 复用 `@ainess/app-start/command` 和 `ainess start`。子命令、服务名、应用配置和传给 Node 的运行条件由各服务入口声明。
- `src/start.ts` 是公开实现。测试从已构建的公开入口启动隔离的 Ainess 进程，验证环境文件、Node 条件和停机行为。
