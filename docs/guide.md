# Desktop guide

[Back to npm-safe Desktop](../README.md)

## 总览 (Overview)

Rendered from the persisted check history:

- **整体安全评分** — average score of all recorded checks, shown on a half-circle gauge (0-100). The arc color follows score thresholds: `>=80` safe, `>=50` suspicious, else dangerous.
- **近7日检查** — a 7-bar mini histogram counting checks per day over the last 7 days.
- **总检查次数** — total number of recorded checks.
- **风险分布** — counts per security level (安全 / 可疑 / 危险 / 未知).
- **最近检查** — the latest 8 checks with level badge and score; clicking an entry opens Installation risk and runs a new preflight.

The dashboard is re-rendered every time you navigate back to the tab.

## 安装风险 (Installation risk)

- Enter an npm package name/spec or a public GitHub repository URL and click **生成风险卡** (or press Enter).
- **检查类型** defaults to automatic detection; choose **普通 npm 包** or **DSH 插件** to override it.
- **Scan scope** — npm inputs check metadata and deep-scan the published source by default. GitHub inputs currently check the repository manifest and README.
- The card shows the package type, resolved immutable source, overall risk, safety score, evidence rows, and actionable findings.
- **LLM 源码复核** runs a fresh model review of the npm release pinned on the card, using the same deep-check engine as the CLI. Enable LLM scanning and source review in the LLM settings first. The result shows completion status, verdict, model calls, source characters and coverage; a successful connection test alone does not review source. GitHub manifest-only cards do not offer this action.
- Source-review results are shown separately from the static score. A malicious verdict raises the displayed risk, while failed or inconclusive reviews are never presented as safe. Review coverage is bounded and does not guarantee that all published source has been reviewed.
- npm sources are resolved to `package@exact-version`; GitHub sources are resolved to `github:owner/repository#commit-sha`.
- Lifecycle scripts and suspicious dependency specs are called out for all packages. DSH plugins also receive checks for misplaced or duplicated host packages, missing or unpublished bundle patches, and incompatible peer ranges.
- **Copy pinned command** copies `npm install package@exact-version` for an ordinary package or `dsh plugin ... add ...` for a DSH plugin. Packages with install lifecycle scripts include `--ignore-scripts` as an additional guardrail.
- Generating or copying the card never installs the package.

For a CLI comparison, enable deep scanning, e.g. `npm-safe check @npm-safe/core --deep -r`, and compare the same package version. The CLI defaults to metadata scanning, so its default result can differ from the desktop preflight.

## 搜索 (Search)

- Enter keywords and an optional result count (1-250, default 20), then click **搜索** (or press Enter).
- Each result shows `name@version`, description, and search score.
- Clicking a result switches to Installation risk, fills the package name, and runs the preflight automatically.

## 监控 (Watch)

- Type a package name and click **添加** to add it to the watchlist (the package must exist on the registry).
- Each list item offers **检查** (jump to Installation risk) and **移除** (remove) actions.
- **刷新全部** refreshes all watched packages at once; the button shows a "处理中..." busy state during the request.

## 评价体系 (Rules)

- Lists every registered rule with its name, id, source (`builtin` / `plugin`), description, enabled state, and effective severity.
- The **启用** switch persists the enabled/disabled state; the severity dropdown persists the severity override. Both take effect on the next scan.
- **重新加载插件** re-scans `~/.npm-safe/rules/` and registers any new plugin rules.

## LLM

- The **启用 LLM 扫描** switch and the provider / API key / model / base URL fields persist to `~/.npm-safe/llm.json`.
- **保存** applies the configuration immediately (the engine provider is recreated at runtime).
- **测试连接** sends a test request to the configured provider.
- **重置** clears unsaved edits and restores the current persisted configuration.
- If no API key is configured, LLM scanning stays disabled and static analysis continues normally.

## 设置 (Settings)

- Read a setting: enter a key (e.g. `proxy`, `lang`) and click **读取**.
- Write a setting: enter a key and value, then click **写入**.
- Results are shown inline; unset keys display "(未设置)".
- **安装安全检查 (Install gate)** — a switch and a threshold input (0-100,
  default 85). Turning it on enables the gate shared with the CLI
  (`installGate.enabled` / `installGate.threshold` in the settings table):
  when active, `npm-safe install` (or the PATH shims / shell wrappers)
  checks every package and requires confirmation for packages scoring below
  the threshold.
