# Desktop guide

[Back to npm-safe Desktop](../README.md)

The four main sections are 检查 (Check), 记录 (Records), 监控 (Watch) and 设置 (Settings). **展开全部入口** restores the seven individual pages. The last saved page still opens, including Search, Rules and Model.

## Installation risk

1. Enter an npm spec or a public GitHub URL. Choose automatic detection, ordinary npm package or DSH plugin and press Enter.
2. Check the recommended next step, integrity and scan coverage independently. A failed download can be retried for the pinned release. The card can name up to eight text files skipped due to size limits or decoding errors. Other skipped entries may include links and images.
3. Expand the evidence to inspect scripts, dependency sources and DSH patch and host compatibility. GitHub checks cover the pinned commit's manifest, README and related declarations. Plugin compatibility may also require the DSH tools version.
4. Copying is available only for eligible low-risk, exact npm releases with verified integrity, complete scans and no unresolved evidence. Copying never installs anything. Changing the input or type invalidates the card.

After enabling both model scanning and source review under **设置 → 模型**, click **LLM 源码复核** to send selected published npm source excerpts to the configured provider. The connection test does not review code. A malicious verdict increases risk. Incomplete or failed reviews hide the command. For a CLI comparison use the same version and `--deep`.

## Version comparison

Start from an exact npm card or history row. Enter another version, tag or range and click **解析版本** to read metadata. Confirm the displayed pins before both tarballs are downloaded. You can cancel. The comparison requires distinct releases of the same package and runs no scripts or models.

Manifest changes come from registry version manifests. Mismatched rule fingerprints, incomplete scans or unverified integrity leave unmatched signals unverified. Startup activity is compared by phase and operation with coverage limitations shown separately. Summary groups display up to 60 entries. Expand either full static report or the full manifest changes. Closing the dialog releases the reports.

## Records

Filter by dangerous, unknown, suspicious or low risk. Search names, versions and commits. Expand statistics for the seven-day distribution and average across checks. Repeated checks can refer to the same package.

Rechecks use the recorded immutable source and check type. **另查最新版** explicitly requests npm's latest tag. Older pinned npm entries use automatic classification. **补充来源** opens an empty input without making a request.

## Local CI reports (trial)

In **记录 → CI 报告** select the [sample](example-ci.json) or `npm-safe ci --json` output. The reader handles UTF-8 and BOM-marked UTF-16LE files up to 4 MiB and 10,000 items. Files stay in the window. Clear the report or close the app to discard the selection.

- Blocked rows use the original `blockingReasons`. Other rows with findings, deferred paths or unresolved checks are optional reviews. Versions are kept separate. Filters leave the original build result intact.
- Opt in to show a unique matching official npm release alongside a card. Check the timestamp, deep-scan policy and threshold. Older reports without a source category remain standalone.
- A file cannot authenticate a build or show its current state. A matching block or high-risk observation hides the command. Static scoring remains independent.

## Search

Under **检查 → 搜索 npm**, enter keywords and a result count (1–250, default 20). Only submission sends the query. Click a result to check the displayed version.

## Watch

Add a registry package by name. Each row can be checked or removed. **刷新关注项** updates metadata and scoring for watched packages, including fresh entries. It skips tarball downloads and may use configured metadata models. Cancelling preserves completed rows. Retry intersects failures with the current list. Pending rows can be resumed separately.

## Settings → Rules

- Lists every registered rule with its name, id, source (`builtin` / `plugin`), description, enabled state, and effective severity.
- The **启用** switch persists the enabled/disabled state; the severity dropdown persists the severity override. Both take effect on the next scan.
- **重新加载插件** re-scans `~/.npm-safe/rules/` and registers any new plugin rules.

## Settings → Model

- The **启用 LLM 扫描** switch and the provider / API key / model / base URL fields persist to `~/.npm-safe/llm.json`.
- **保存** applies the configuration immediately (the engine provider is recreated at runtime).
- **测试连接** sends a test request to the configured provider.
- **重置** clears unsaved edits and restores the current persisted configuration.
- If no API key is configured, LLM scanning stays disabled and static analysis continues normally.

## Settings → General

- Read a setting: enter a key (e.g. `proxy`, `lang`) and click **读取**.
- Write a setting: enter a key and value, then click **写入**.
- Results are shown inline; unset keys display "(未设置)".
- **安装安全检查 (Install gate)** — a switch and a threshold input (0-100,
  default 85). Turning it on enables the gate shared with the CLI
  (`installGate.enabled` / `installGate.threshold` in the settings table):
  when active, `npm-safe install` (or the PATH shims / shell wrappers)
  checks every package and requires confirmation for packages scoring below
  the threshold.
