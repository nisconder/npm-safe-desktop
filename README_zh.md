# npm-safe 桌面版

[English](README.md) · [各页面使用指南](docs/guide_zh.md) · [桌面版下载](https://github.com/nisconder/npm-safe-desktop/releases) · [历史版本](https://github.com/nisconder/npm-safe/releases)

把 npm 包名或公开 GitHub 仓库地址粘贴进窗口，就能查看安装脚本、依赖来源和具体风险。你可以先读完证据，再决定要不要复制安装命令。**生成风险卡和复制命令都不会安装任何东西。**

## 下载与启动

| 下载完整 ZIP | 解压后打开 | 系统组件 |
|---|---|---|
| [Windows x64](https://github.com/nisconder/npm-safe-desktop/releases/latest/download/npm-safe-windows-x64.zip) | `npm-safe.exe` | WebView2 |
| [Linux x64](https://github.com/nisconder/npm-safe-desktop/releases/latest/download/npm-safe-linux-x64.zip) | `npm-safe` | GTK 3 和 WebKitGTK 4.1 |
| [macOS（Intel）](https://github.com/nisconder/npm-safe-desktop/releases/latest/download/npm-safe-macos-x64.zip) | `npm-safe.app` | 系统 WebKit |

**请将整个 ZIP 解压到新文件夹。** Windows 和 Linux 用户需将 `runtime` 与程序放在一起。应用自带 Node.js 和扫描引擎，第一次检查无需配置 API 密钥。

升级前先退出应用，把完整 ZIP 解压到新目录。新版会读取本机已有的扫描历史，确认启动成功后再清理旧目录。[旧版安装包](https://github.com/nisconder/npm-safe/releases)仍可下载。

## 检查第一个包

打开左侧的**安装风险**，输入 `lodash`，保留**自动识别**，按回车或点击**生成风险卡**。先看解析出的版本，再展开风险项核对原因。

2.2 支持指定版本、范围或标签，例如 `lodash@4.17.21`、`express@^5` 或 `typescript@next`。点击搜索结果或最近检查中的包名，会按显示的版本复查。旧历史缺少版本号时，仍按包名查询。

![示例风险卡，展示锁定的版本、检查结果与证据](docs/desktop-preflight.png)

| 风险卡 | 建议操作 |
|---|---|
| 低风险 | 核对包名、来源和固定版本，确认与预期一致。 |
| 需审查 | 逐条查看警告，尤其留意安装脚本和外部依赖。 |
| 高风险 | 暂停安装，检查证据或改查其他版本。 |

单项显示“未知”时，请先查看缺少了哪些信息。静态检查可能遗漏运行时行为。需要安装时，点击**复制安装命令**，确认内容后再自行在终端运行。

## 哪些内容会被检查

- **npm 包**会检查元数据和发布文件。指定版本时可以输入 `lodash@4.17.21`。
- **公开 GitHub 仓库**会检查项目清单和 README。风险卡会显示对应提交号，检查范围不包括完整仓库源码。
- **DSH 插件**还会检查宿主版本兼容性和补丁文件。识别不正确时，可在“检查类型”中手动选择“DSH 插件”。

## 再次检查与历史

在**搜索**中找到包并点击结果，可以直接生成风险卡。在**监控**中加入经常使用的包，之后用“刷新全部”重新检查。**总览**显示最近记录、近七天检查次数和风险分布。

![总览页中的近期检查和风险分布示例](docs/desktop-overview.png)

## 数据与常见问题

- **历史保存在哪里？** 桌面端与命令行共用本机的 `~/.npm-safe/npm-safe.db`。图片中的数据仅作演示。
- **会把源码发给模型吗？** 默认关闭。启用模型和源码复核后，点击风险卡里的“LLM 源码复核”会把选定的发布源码片段发给你配置的服务。
- **窗口无法打开？** 确认已完整解压，且 Windows 已安装 WebView2。升级时请重新解压完整 ZIP，保留配套文件。
- **一直连接超时？** 包检查需要访问 npm 注册表或 GitHub。检查网络及“设置”中的代理后重试。

[使用指南](docs/guide_zh.md) · [报告安全问题](SECURITY.md) · [Apache-2.0 许可](LICENSE)
