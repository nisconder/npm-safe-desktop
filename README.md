# npm-safe Desktop

[中文](README_zh.md) · [Screen guide](docs/guide.md) · [Desktop releases](https://github.com/nisconder/npm-safe-desktop/releases) · [Older versions](https://github.com/nisconder/npm-safe/releases)

Paste an npm package name or a public GitHub URL to see install scripts, dependency sources and risk findings. Read the evidence before deciding whether to copy the suggested command. **Generating a risk card and copying a command never install the package.**

> The 2.3.0 source tree pins the 87-rule scanner and adds evidence locations, version comparisons and an optional CI report reader. Downloads below point to the latest published build. Check its release tag for available features.

## Download and start

| Download the full ZIP | Open after extraction | System component |
|---|---|---|
| [Windows x64](https://github.com/nisconder/npm-safe-desktop/releases/latest/download/npm-safe-windows-x64.zip) | `npm-safe.exe` | WebView2 |
| [Linux x64](https://github.com/nisconder/npm-safe-desktop/releases/latest/download/npm-safe-linux-x64.zip) | `npm-safe` | GTK 3 and WebKitGTK 4.1 |
| [macOS (Intel)](https://github.com/nisconder/npm-safe-desktop/releases/latest/download/npm-safe-macos-x64.zip) | `npm-safe.app` | System WebKit |

**Extract the entire ZIP into a new folder.** On Windows and Linux, keep `runtime` beside the executable. Node.js and the scanner are included. Your first check requires no API key.

To upgrade, close the running app and extract the full ZIP into a new folder. Keep the old folder until the new app opens. Your local scan history remains available. [Older builds](https://github.com/nisconder/npm-safe/releases) remain available.

## Check your first package

The interface uses Chinese labels. Open **检查 → 安装风险** (Check → Installation risk), enter `lodash`, leave **自动识别** (Auto) selected and press Enter or click **生成风险卡** (Generate risk card). Check the resolved version, then read the individual findings.

When a finding includes **证据位置** (Evidence location), use the package-relative path and optional line number to inspect that release. A location such as `package/.npmrc:2` points to the second line in the published file. The card does not display a credential excerpt or open a local file.

You can enter a release, a range or a tag, for example `lodash@4.17.21`, `express@^5` or `typescript@next`. Rechecks use the saved npm release or GitHub commit. Incomplete records require an explicit source before a new check.

![Example risk card with the pinned version, checks and supporting evidence](docs/desktop-preflight.png)

| Card | What to do |
|---|---|
| 低风险 · Low risk | Confirm the name, source and pinned version match your intended package. |
| 需审查 · Review needed | Inspect warnings, particularly install scripts and external dependencies. |
| 高风险 · High risk | Pause installation and review the evidence or check another version. |

For a check marked **未知** (Unknown), look for missing information. Static checks may miss runtime behavior. The **复制安装命令** button appears only for eligible low-risk npm releases with verified integrity, complete scan coverage and no unresolved checks.

## What gets checked

- **npm packages** include metadata and published files. To check a particular release, try `lodash@4.17.21`.
- **Public GitHub URLs** resolve to a commit. The check covers the manifest and README. Other repository files are outside its scope.
- **DSH plugins** receive additional compatibility and patch checks. You can select **DSH 插件** manually if automatic detection gets the type wrong.

## Revisit a package

- Submit a query under **检查 → 搜索 npm** to search the registry.
- Filter **记录** (History) by risk. Use **版本对比** to resolve a target, then confirm both downloads. Expand **统计详情** for averages and seven-day activity.
- Under **监控**, **刷新关注项** updates only watched packages. Cancel, resume pending items or retry just the failures.
- Find model and rule controls under **设置**. Use **展开全部入口** to restore the seven navigation entries.

![Sample overview of recent checks and risk distribution](docs/desktop-overview.png)

## Try the local CI report reader

Open **记录 → CI 报告** and choose the [three-version sample](docs/example-ci.json) or a local `npm-safe ci --json` file. The sample contains one blocking item, one optional review and one remaining item. Files stay in the window. A separate opt-in shows a matching historical snapshot beside the card when the registry and exact release match uniquely.

## Privacy and troubleshooting

- **Where is history stored?** Desktop and CLI share `~/.npm-safe/npm-safe.db` on your machine. Screenshots use illustrative data.
- **Is source sent to a model?** This is off by default. After enabling model and source review, clicking **LLM 源码复核** sends selected published source excerpts to your configured provider.
- **Window won't open?** Check that you extracted all files and Windows has WebView2. Upgrade by extracting a complete ZIP to a fresh folder.
- **Requests time out?** Lookups require access to the npm registry or GitHub. Check your connection and proxy in **设置** (Settings).

[Screen guide](docs/guide.md) · [Report a security issue](SECURITY.md) · [Apache-2.0 license](LICENSE)
