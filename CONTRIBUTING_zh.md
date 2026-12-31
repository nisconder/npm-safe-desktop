# 参与桌面端开发

Wails 宿主内嵌本地 HTML、CSS 和 JavaScript。前端通过 `Engine.Call` 调用 Go 宿主，宿主通过标准输入输出与 Node 子进程交换 JSON-RPC 消息。兼容版沿用 Neutralino 的扩展通信方式。两版共用 `resources/extensions/core/engine.mjs` 和 `workflows.mjs` 中的具名操作以及 CLI 数据库。CI 试用区仅在网页视图中读取文件，没有上传或通用文件读取接口。

## 开发与打包

请将核心仓库 `npm-store` 与本仓库 `npm-safe-desktop` 放在同一级目录。解压版自带运行时。开发使用 Node.js 24、pnpm 10.34.5 和 Go 1.26 或更高版本。Windows 需要在 PATH 中提供 `windres`，Linux 需要 GTK 3 和 WebKitGTK 4.1 开发包。macOS 需要安装 Xcode 命令行工具，所用 SDK 应包含 UniformTypeIdentifiers 框架。

以下命令从 `npm-safe-desktop` 根目录执行。先构建核心，再安装桌面依赖，以便 pnpm 能链接本地 CLI。

```sh
pnpm --dir ../npm-store install --frozen-lockfile
pnpm --dir ../npm-store run build
pnpm install --frozen-lockfile
pnpm run lint
pnpm test
pnpm run build
```

安装依赖前也可以运行 `pnpm run lint`。它核对 `resources/index.html` 直接引用的本地脚本、样式表、图标和图片，确认它们列在 `main.go` 的 `assets embed.FS` 显式文件清单中，并检查清单中的文件是否存在。检查不覆盖 CSS 内的 URL 或 JavaScript 动态加载的资源。

执行 `pnpm run run` 可启动开发窗口。`pnpm test` 运行前端、引擎桥接和版本对齐测试。`@npm-safe/core` 通过 `link:../npm-store` 指向本地核心。两个仓库的 `package.json` 及 `neutralino.config.json` 需要使用同一版本。桌面目录、资源、测试和宿主代码均在本仓库根目录下，核心仓库无需安装桌面依赖。

构建器将 Wails 程序和锁定的生产依赖打包到 `dist/release-wails/`，随后解压验证内置引擎和内存 SQLite 查询。离线构建前需备好 pnpm 及 Go 模块缓存，将 `NODE_LICENSE_FILE` 指向对应 Node.js 版本的许可文件。

兼容版使用 `pnpm run run:legacy` 或 `pnpm run build:legacy`。两条命令都会执行 `neu update`，兼容版 ZIP 位于 `dist/release-legacy/`。

若窗口打不开，请确认系统 WebView 正常并重新完整解压。若注册表查询超时，请检查应用中保存的代理设置并重启。分享诊断日志前请隐去私有包名及敏感配置。

## 与核心协作

- `core-revision.txt` 固定 CI 所用的核心提交。联调读取相邻目录的当前代码，构建结果中的 `release-info-*.json` 分别记录桌面和核心提交号。发布构建应使用两个干净工作树。
- 需要新引擎接口时，先提交核心改动，再更新本仓库的完整提交号。托管 CI 需要能从 `nisconder/npm-safe` 读取该提交。
- Wails 发布工作流从桌面仓库生成更新地址，构建时通过 `NPM_SAFE_RELEASE_REPOSITORY` 传入 `owner/repo`。本地未设置时沿用原项目的更新地址。旧客户端仍指向原发布页，迁移时须保留原下载入口或提示用户手动下载完整 ZIP。
- 本仓库从 `nisconder/npm-safe` 的本地快照拆出。对应的公开核心提交见 `core-revision.txt`。原始路径为 `packages/desktop`、`packages/core/test/desktop-*.test.ts` 和桌面发布工作流。
