const advice = {
  stop: ["暂停安装", "先核对来源、发布摘要和高风险发现。"],
  manifest: ["核对固定提交", "仅检查 GitHub 清单、README 和相关声明，未对 npm 发布归档做深扫。"],
  missing: ["核对来源与版本", "缺少可验证的固定目标或命令与目标不一致，请确认来源后重新检查。"],
  retry: ["重新获取固定版本", "没有取得归档检查结果，请检查网络后重试。"],
  coverage: ["查看覆盖缺口", "先检查未覆盖的范围。遇到文件大小或解析上限时，请人工核对相关文件。"],
  pending: ["正在复核源码", "等待本次复核结果。"],
  review: ["先复核证据", "查看下方的检查结果及未解析路径，再决定是否继续。"],
  preview: ["可预览固定版本命令", "本次静态检查未见明显风险。建议先在隔离环境中验证。"],
};
function decisionState(card) {
  const r = card.assessment, review = card.review;
  const state = workflow.decision(r, { ...review, malicious: card.malicious }, sourceReviewInFlight.has(card.key));
  const ci = ciTrial.match(r);
  const command = state === "preview" && !ci?.blocked && !ci?.alert ? r.safeInstallCommand : null;
  return { state, ci, command };
}
function decisionMarkup(card) {
  const { state, ci, command } = decisionState(card);
  const r = card.assessment, c = r.coverage, github = r.sourceKind === "github";
  const integrity = c?.integrityMismatch ? "摘要不一致" : r.integrityVerified === true ? "摘要已核验" : "摘要未核验";
  const status = { complete: "深扫完成", partial: "深扫覆盖不全", failed: "深扫失败", unavailable: "未取得归档" };
  const scope = github ? "GitHub 声明检查" : integrity + " · " + (status[c?.status] ?? "深扫状态缺失");
  const gap = c && (c.startupReviews || c.deferredRuntimePaths)
    ? `<p>待复核启动行为 ${count(c.startupReviews)} 项 · 延后路径 ${count(c.deferredRuntimePaths)} 条</p>` : "";
  const counts = c && !github && c.status !== "unavailable" ? `<span>已扫描 ${count(c.filesScanned)} 个文件 · 跳过 ${count(c.filesSkipped)} 个文件</span>` : "";
  const skipped = c?.skippedText?.length ? `<div class="text-gaps"><strong>未扫描的文本文件（最多 8 个）</strong>
    ${c.skippedText.slice(0, 8).map(x => `<p><code>${esc(x.path)}</code> · ${x.reason === "byte-limit" ? "超过字节上限" : "无法解码"}</p>`).join("")}</div>` : "";
  let [title, detail] = advice[state];
  if (state === "review" && !card.review.error && !card.review.report && !card.review.superseded) {
    const lifecycle = r.findings.find(f => f.id === "lifecycle-script");
    const warning = r.findings.find(f => f.severity === "warning");
    if (lifecycle) {
      // Only promote the first known hook. Its full command and advice stay with the evidence.
      const hook = /^(preinstall|install|postinstall):/.exec(lifecycle.detail)?.[1];
      title = "先看安装脚本";
      detail = hook ? `安装时会自动运行 ${hook}。` : "此版本声明了安装时自动运行的脚本。";
    } else if (warning?.title) detail = warning.title;
  }
  if (state === "coverage" && skipped) detail = "请在隔离环境中人工检查未扫描的文本文件。";
  if (state === "review" && card.review.superseded) detail = "上一张卡的复核不适用于本次结果。需要时请重新复核。";
  if (state === "review" && (card.review.error || card.review.report)) detail = "请查看源码复核结果及其覆盖范围。";
  if (state === "stop") {
    const danger = r.findings?.find(f => f?.severity === "danger");
    if (card.malicious || isMalicious(card.review.report)) detail = "此卡的源码复核曾发现恶意行为，请核实证据。";
    else if (c?.integrityMismatch) detail = "发布摘要不一致，请先核对来源和版本。";
    else if (danger?.title) detail = danger.title + "。" + detail;
  }
  if (state === "preview" && ci?.alert) [title, detail] = ["核对项目报告中的风险信号", "关联报告中有高风险证据，请先核实。"];
  if (state === "preview" && ci?.blocked) [title, detail] = ["先核对项目阻断原因", "此版本的静态检查为低风险，关联的项目报告仍有阻断项。"];
  const panel = ci ? `<aside class="ci-context"><strong>${esc(ci.verdict)} · ${esc(ci.label)}</strong>
      <p>${esc(ci.policy)}</p><p class="muted">官方 npm 源 · 同版本历史快照，当前构建状态请以项目为准。</p></aside>` : "";
  return `<div class="decision-box ${command ? "ready" : state === "stop" ? "halt" : ""}">
      <div><strong class="decision-title">${esc(title)}</strong><p>${esc(detail)}</p>
      <p class="scope-line"><span>${scope}</span>${counts}</p>${skipped}${gap}
      ${c?.reason && !skipped ? `<p class="muted">${esc(c.reason)}</p>` : ""}
      ${state === "retry" && card.exactVersion ? '<button class="btn btn-sm" data-retry-pin>重新检查此版本</button>' : ""}</div>
      ${panel}</div>
    ${command ? `<div class="command-row"><code>${esc(command)}</code>
      <button class="copy-command-btn" data-copy-command>复制安装命令</button><small>仅复制，不执行</small></div>` : ""}`;
}
function bindDecision(card) {
  onRiskClick("retry-pin", () => {
    if (activeRiskCard === card && card.exactVersion) checkName(card.assessment.pinnedSpec, card.targetKind);
  });
  onRiskClick("copy-command", async event => {
    if (activeRiskCard !== card) return;
    const { command } = decisionState(card);
    if (!command) return;
    const button = event.currentTarget;
    try {
      if (shell()) {
        if (!(await runtime.ClipboardSetText(command))) throw new Error();
      } else await Neutralino.clipboard.writeText(command);
      if (activeRiskCard !== card) return;
      button.textContent = "已复制";
      setTimeout(() => { button.textContent = "复制安装命令"; }, 1600);
      setStatus("固定版本命令已复制，应用没有执行安装。", "success");
    } catch { setStatus("复制失败", "error"); }
  });
}
function refreshDecision(card) {
  const box = riskPart("decision");
  if (!box || activeRiskCard !== card) return;
  box.innerHTML = decisionMarkup(card);
  bindDecision(card);
}
function renderInstallRisk(result, targetKind = "auto") {
  const { packageName: name, version, checks = [], findings = [], sourceKind } = result;
  const key = JSON.stringify([name, version]);
  const exactVersion = sourceKind === "npm" && !!workflow.pin(result, targetKind);
  const card = activeRiskCard = {
    name, version, key, assessment: result, targetKind, exactVersion,
    review: { superseded: exactVersion && sourceReviewInFlight.has(key) },
  };
  const checkedAt = new Date(result.inspectedAt).toLocaleString("zh-CN");
  const title = result.packageKind === "dsh-plugin" ? "DSH 安装契约" : "npm 安装检查";
  const withheld = result.coverage?.omittedFindings;
  const details = findings.map(findingRow).join("") || '<div class="muted">没有列出额外的风险项。</div>';
  const source = sourceKind === "github" ? result.pinnedSpec : version;
  byId("check-result").innerHTML = `
    <article class="install-risk-card risk-${esc(result.riskLevel)}" data-risk-card>
      <header class="risk-card-header">
        <div><div class="risk-identity"><h3>${esc(name)}</h3><span class="risk-version">${esc(source)}</span></div>
          <div class="risk-source-line"><span>${packageKind(result)}</span>
          <span>${esc(result.sourceLabel)}</span>
          <button class="source-link" data-open-source>查看来源</button></div></div>
        <div class="risk-verdict" data-risk-verdict>${riskVerdictMarkup(result, card)}</div>
      </header>
      <div data-decision>${decisionMarkup(card)}</div>
      <div class="risk-tools">
        <span class="muted">静态安全分 <strong>${esc(result.safetyScore)}</strong>/100</span>
        ${exactVersion ? `<button class="btn btn-sm" data-compare-name="${esc(name)}" data-from="${esc(version)}">与另一版本比较</button>` : ""}
        <button class="btn btn-sm text" data-open-rules>查看扫描规则</button>
      </div>
      ${findings.length ? riskSection("需要处理", findings.length + " 项" + (withheld ? " · 另有 " + count(withheld) + " 项未展开" : ""), "risk-findings", details) : ""}
      <details class="evidence" ${checks.some(c => c.status !== "pass") ? "open" : ""}>
        <summary>${title} · ${checks.length} 项证据</summary>
        <p class="muted">${esc(result.summary)}</p>
        <div class="risk-check-grid">${checks.map(checkRow).join("")}</div>
      </details>
      ${sourceKind === "npm" ? `<section class="source-review-panel" data-source-review-panel aria-live="polite">${sourceReviewMarkup(card)}</section>` : ""}
      <footer class="risk-card-footer"><span>扫描于 ${esc(checkedAt)}</span><span>静态检查不判断项目 CI 结果</span></footer>
    </article>`;
  if (sourceKind === "npm") bindSourceReview(card);
  bindDecision(card);
  onRiskClick("open-rules", () => switchTab("rules"));
  onRiskClick("open-source", () => {
    try {
      const url = new URL(result.sourceUrl);
      const domain = sourceKind === "github" ? "github.com" : "www.npmjs.com";
      if (url.origin !== "https://" + domain || url.username || url.password) throw new Error();
      openUrl(url.href);
    } catch { setStatus("无法确认来源地址。", "error"); }
  });
}
